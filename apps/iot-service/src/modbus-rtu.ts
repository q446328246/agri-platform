import { asModbusException, decodeReadBits, decodeReadRegisters, decodeWriteEcho, isException, type ModbusFunctionCode } from "./modbus-tcp.js";

/**
 * Modbus RTU 客户端（协议规范：Modbus over Serial Line Specification V1.0）。
 *
 * RS-485 总线上讲话的主站：平台侧网关按台账给出的串口参数（/dev/ttyUSB0、COM3 等）
 * 直连现场网关或设备的 RS-485 口。帧与 Modbus TCP 不同——没有长度字段，靠 CRC16 收尾，
 * 一帧是「单元标识 + PDU + CRC 低字节 + CRC 高字节」。
 *
 * PDU 层与 Modbus TCP 完全一致（功能码与编解码复用 modbus-tcp.js），
 * 网关、剖面、指令状态机都不感知传输层差异；串口断开/超时的重连语义与 TCP 版相同。
 *
 * 传输层做成可注入的端口抽象：生产实现动态加载 serialport（有串口才用得上），
 * 测试与无串口环境注入假端口，不引入真实硬件依赖。
 */

/** 请求超时缺省值：与 TCP 版同一口径 */
export const MODBUS_RTU_DEFAULT_TIMEOUT_MS = 2_000;

/** 缺省串口参数：现场 RS-485 通信 8N1 9600 是绝大多数设备的出厂设置 */
export const MODBUS_RTU_DEFAULT_BAUD_RATE = 9_600;
export const MODBUS_RTU_DEFAULT_DATA_BITS = 8;
export const MODBUS_RTU_DEFAULT_STOP_BITS = 1;
export const MODBUS_RTU_DEFAULT_PARITY: Parity = "none";

export type Parity = "none" | "even" | "odd";

/** 一次 RTU 事务的端口参数 */
export interface ModbusRtuEndpoint {
  /** 串口设备路径：Linux /dev/ttyUSB0，Windows COM3 */
  serialPort: string;
  baudRate?: number;
  dataBits?: number;
  parity?: Parity;
  stopBits?: number;
  /** 单元标识（从站地址）：RS-485 总线上挂多台设备时逐台不同，0 为广播 */
  unitId?: number;
  timeoutMs?: number;
}

/** 串口抽象：生产实现包 serialport，测试注入假端口 */
export interface SerialPortLike {
  open(): Promise<void>;
  close(): Promise<void>;
  write(frame: Buffer): Promise<void>;
  onData(handler: (chunk: Buffer) => void): void;
  onError(handler: (error: Error) => void): void;
}

export interface SerialPortOptions {
  path: string;
  baudRate: number;
  dataBits: number;
  parity: Parity;
  stopBits: number;
}

interface PendingTransaction {
  /** 请求 PDU：响应按 FIFO 配对，写帧与响应都从队头取 */
  pdu: Buffer;
  resolve: (pdu: Buffer) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

function checkSerialPort(serialPort: string): void {
  if (typeof serialPort !== "string" || !serialPort.trim()) throw new Error("串口路径（serialPort）需为非空设备路径，如 /dev/ttyUSB0 或 COM3");
}

function checkNumber(name: string, value: number | undefined, fallback: number, min: number, max: number): number {
  const resolved = value === undefined || value === null ? fallback : Number(value);
  if (!Number.isInteger(resolved) || resolved < min || resolved > max) throw new Error(`${name}需为 ${min}~${max} 的整数`);
  return resolved;
}

/**
 * Modbus RTU CRC16：多项式 0xA001（0x8005 的反射形），初值 0xFFFF，
 * 结果低字节在前追加到帧尾。这是 RS-485 帧的唯一完整性校验，算错整个总线都不应答。
 */
export function crc16Modbus(buffer: Buffer): number {
  let crc = 0xffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc ^= buffer[index]!;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return crc & 0xffff;
}

/** 组 RTU 帧：单元标识 + PDU + CRC（低字节在前） */
export function encodeModbusRtuFrame(unitId: number, pdu: Buffer): Buffer {
  if (!Number.isInteger(unitId) || unitId < 0 || unitId > 0xff) throw new Error(`单元标识需为 0~255 的整数，收到 ${unitId}`);
  const crc = crc16Modbus(Buffer.concat([Buffer.from([unitId]), pdu]));
  const frame = Buffer.alloc(pdu.length + 3);
  frame[0] = unitId;
  pdu.copy(frame, 1);
  frame.writeUInt8(crc & 0xff, pdu.length + 1);
  frame.writeUInt8((crc >>> 8) & 0xff, pdu.length + 2);
  return frame;
}

/**
 * 从累积缓冲区取出一帧完整 RTU 响应并校验 CRC。
 *
 * RTU 帧没有长度字段，按「已知响应形状」定界：读类响应第 2 字节是字节数，
 * 写类回显与异常响应长度固定。拼不齐返回 null 等后续数据；
 * 帧尾 CRC 错误视为对端非 Modbus 流量，整帧按传输错误报出。
 */
export function takeModbusRtuFrame(buffer: Buffer): { frame: Buffer; rest: Buffer } | null {
  if (buffer.length < 5) return null; // 最短一帧：单元 + 功能码 + 异常码 + CRC
  const functionCode = buffer[1]!;
  // 读类响应：单元(1) + 功能码(1) + 字节数(1) + 数据 + CRC(2)
  if (functionCode <= 0x04) {
    const byteCount = buffer[2]!;
    if (byteCount === 0) throw new Error("RTU 响应字节数为 0，帧非法");
    return consumeFrame(buffer, 5 + byteCount);
  }
  // 写回显（05/06/0f/10）：单元 + 5 字节 PDU 回显 + CRC
  if (functionCode <= 0x10) return consumeFrame(buffer, 8);
  // 异常响应：单元 + 功能码|0x80 + 异常码 + CRC
  return consumeFrame(buffer, 5);
}

/** 校验 CRC 并消费指定长度的帧 */
function consumeFrame(buffer: Buffer, total: number): { frame: Buffer; rest: Buffer } | null {
  if (buffer.length < total) return null;
  const frame = buffer.subarray(0, total);
  const received = frame.readUInt8(frame.length - 2)! + (frame.readUInt8(frame.length - 1)! << 8);
  const bodyWithUnit = frame.subarray(0, frame.length - 2);
  if (crc16Modbus(bodyWithUnit) !== received) {
    throw new Error("RTU 响应 CRC 校验失败，对端不是 Modbus 从站或总线受扰");
  }
  return { frame, rest: buffer.subarray(total) };
}

/** 请求 PDU：读位（FC01/02）/ 读寄存器（FC03/04），形状与 TCP 版一致 */
function encodeReadRequest(functionCode: ModbusFunctionCode, address: number, quantity: number): Buffer {
  if (!Number.isInteger(address) || address < 0 || address > 0xffff) throw new Error("起始地址需为 0~65535 的寄存器/线圈地址");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 125) throw new Error("读取数量需为 1~125 的整数");
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(functionCode, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(quantity, 3);
  return pdu;
}

function encodeWriteCoilRequest(address: number, on: boolean): Buffer {
  if (!Number.isInteger(address) || address < 0 || address > 0xffff) throw new Error("线圈地址需为 0~65535 的整数");
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(0x05, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(on ? 0xff00 : 0x0000, 3);
  return pdu;
}

function encodeWriteRegisterRequest(address: number, value: number): Buffer {
  if (!Number.isInteger(address) || address < 0 || address > 0xffff) throw new Error("寄存器地址需为 0~65535 的整数");
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new Error("寄存器值需为 0~65535 的 16 位无符号整数");
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(0x06, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(value, 3);
  return pdu;
}

function encodeWriteRegistersRequest(address: number, values: number[]): Buffer {
  if (!Number.isInteger(address) || address < 0 || address > 0xffff) throw new Error("起始寄存器地址需为 0~65535 的整数");
  if (!Number.isInteger(values.length) || values.length < 1 || values.length > 123) throw new Error("写入数量需为 1~123 的整数");
  const pdu = Buffer.alloc(6 + values.length * 2);
  pdu.writeUInt8(0x10, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(values.length, 3);
  pdu.writeUInt8(values.length * 2, 5);
  values.forEach((value, index) => {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new Error("寄存器值需为 0~65535 的 16 位无符号整数");
    pdu.writeUInt16BE(value, 6 + index * 2);
  });
  return pdu;
}

/**
 * Modbus RTU 长连接客户端：一个串口一条链路，事务串行排队——
 * RS-485 是半双工总线，同一时刻只能有一方在说话，并发请求会互相踩帧。
 */
export class ModbusRtuClient {
  private readonly endpoint: Required<ModbusRtuEndpoint>;
  private port: SerialPortLike | null = null;
  /** 端口创建的串行化：并发事务不能各建一条连接，否则同一串口上会重复注册数据回调 */
  private portPromise: Promise<void> | null = null;
  /** close 之后的标记：创建中的端口就地关掉，不留句柄 */
  private closed = false;
  private buffer: Buffer = Buffer.alloc(0);
  private readonly queue: PendingTransaction[] = [];
  /** 已写到总线、还在等响应的队头事务：防止后入队的请求把队头重发一遍 */
  private inflight: PendingTransaction | null = null;

  constructor(
    endpoint: ModbusRtuEndpoint,
    private readonly transportFactory?: (options: SerialPortOptions) => SerialPortLike | Promise<SerialPortLike>,
  ) {
    checkSerialPort(endpoint.serialPort);
    const checkParity = (value: Parity | undefined): Parity => {
      const resolved = value ?? MODBUS_RTU_DEFAULT_PARITY;
      if (!["none", "even", "odd"].includes(resolved)) throw new Error("校验位需为 none/even/odd");
      return resolved;
    };
    this.endpoint = {
      serialPort: endpoint.serialPort.trim(),
      baudRate: checkNumber("波特率", endpoint.baudRate, MODBUS_RTU_DEFAULT_BAUD_RATE, 600, 921_600),
      dataBits: checkNumber("数据位", endpoint.dataBits, MODBUS_RTU_DEFAULT_DATA_BITS, 5, 8),
      parity: checkParity(endpoint.parity),
      stopBits: checkNumber("停止位", endpoint.stopBits, MODBUS_RTU_DEFAULT_STOP_BITS, 1, 2),
      unitId: checkNumber("单元标识", endpoint.unitId, 1, 0, 255),
      timeoutMs: checkNumber("事务超时", endpoint.timeoutMs, MODBUS_RTU_DEFAULT_TIMEOUT_MS, 100, 60_000),
    };
  }

  async readCoils(address: number, quantity: number): Promise<boolean[]> {
    const pdu = await this.transact(encodeReadRequest(0x01, address, quantity));
    return decodeReadBits(pdu, quantity);
  }

  async readDiscreteInputs(address: number, quantity: number): Promise<boolean[]> {
    const pdu = await this.transact(encodeReadRequest(0x02, address, quantity));
    return decodeReadBits(pdu, quantity);
  }

  async readHoldingRegisters(address: number, quantity: number): Promise<number[]> {
    const pdu = await this.transact(encodeReadRequest(0x03, address, quantity));
    return decodeReadRegisters(pdu, quantity);
  }

  async readInputRegisters(address: number, quantity: number): Promise<number[]> {
    const pdu = await this.transact(encodeReadRequest(0x04, address, quantity));
    return decodeReadRegisters(pdu, quantity);
  }

  async writeCoil(address: number, on: boolean): Promise<void> {
    const echo = decodeWriteEcho(await this.transact(encodeWriteCoilRequest(address, on)), 0x05);
    if (echo.address !== address || echo.value !== (on ? 0xff00 : 0)) throw new Error("写线圈响应回显与请求不一致");
  }

  async writeRegister(address: number, value: number): Promise<void> {
    const echo = decodeWriteEcho(await this.transact(encodeWriteRegisterRequest(address, value)), 0x06);
    if (echo.address !== address || echo.value !== value) throw new Error("写寄存器响应回显与请求不一致");
  }

  async writeRegisters(address: number, values: number[]): Promise<void> {
    const pdu = await this.transact(encodeWriteRegistersRequest(address, values));
    if (isException(pdu)) throw asModbusException(pdu);
    if (pdu.length < 4) throw new Error("写多个寄存器响应被截断");
    if (pdu.readUInt8(0) !== 0x10) throw new Error("写多个寄存器响应功能码不符");
    if (pdu.readUInt16BE(1) !== address || pdu.readUInt16BE(3) !== values.length) throw new Error("写多个寄存器响应回显与请求不一致");
  }

  /** 广播地址（unitId=0）：只允许写类指令，从站不应答 */
  isBroadcast(): boolean {
    return this.endpoint.unitId === 0;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.inflight = null;
    for (const waiting of this.queue) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error("Modbus RTU 客户端已关闭"));
    }
    this.queue.length = 0;
    // 端口还在创建中：等它建完再关，避免句柄泄漏
    if (this.portPromise) await this.portPromise.catch(() => undefined);
    const port = this.port;
    this.port = null;
    this.portPromise = null;
    if (!port) return;
    await port.close().catch(() => undefined);
  }

  /** 串行执行一个事务：请求帧发出后等同单元标识的响应。半双工总线，同一时刻只有一个事务在飞 */
  private async transact(pdu: Buffer): Promise<Buffer> {
    if (this.isBroadcast()) throw new Error("广播地址（unitId=0）只允许写类指令，不接受应答等待");
    await this.ensurePort();
    if (this.closed) throw new Error("Modbus RTU 客户端已关闭");
    return await new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.queue.findIndex((waiting) => waiting.resolve === resolve);
        if (index >= 0) this.queue.splice(index, 1);
        if (this.inflight && this.inflight.resolve === resolve) {
          this.inflight = null;
          this.pumpNext(); // 在飞事务超时：总线空出来，放行下一个队头
        }
        reject(new Error(`Modbus RTU 事务超过 ${this.endpoint.timeoutMs}ms 无响应（${this.endpoint.serialPort}）`));
      }, this.endpoint.timeoutMs);
      this.queue.push({ pdu, resolve, reject, timer });
      if (this.inflight) return; // 已有请求在总线上，等它的响应回来再发
      this.inflight = this.queue[0]!;
      void this.writeHead();
    });
  }

  /** 端口创建的串行化：并发事务不能各建一条连接，否则同一串口会重复注册数据回调 */
  private ensurePort(): Promise<void> {
    if (this.port) return Promise.resolve();
    if (!this.portPromise) {
      const creating = this.createPort();
      this.portPromise = creating;
      void creating.then(
        () => { if (this.portPromise === creating) this.portPromise = null; },
        () => { if (this.portPromise === creating) this.portPromise = null; },
      );
    }
    return this.portPromise;
  }

  private async createPort(): Promise<void> {
    const factory = this.transportFactory ?? defaultSerialPortFactory;
    const created = await factory({
      path: this.endpoint.serialPort,
      baudRate: this.endpoint.baudRate,
      dataBits: this.endpoint.dataBits,
      parity: this.endpoint.parity,
      stopBits: this.endpoint.stopBits,
    });
    if (this.closed) {
      // close 在建口期间到达：就地关掉，不留句柄
      await created.close().catch(() => undefined);
      return;
    }
    this.port = created;
    this.buffer = Buffer.alloc(0);
    this.port.onData((chunk) => this.onData(chunk));
    this.port.onError((error) => this.onPortFailure(error));
    await this.port.open();
  }

  /** 把队头请求写到总线；写完等它的响应回来再发下一个 */
  private async writeHead(): Promise<void> {
    if (!this.port || !this.inflight) return;
    const head = this.inflight;
    try {
      await this.port.write(encodeModbusRtuFrame(this.endpoint.unitId, head.pdu));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.failHead(`Modbus RTU 写入失败：${reason}`);
    }
  }

  /** 响应到达：定界、校验 CRC、交给在飞事务，完成后立即发下一个队头 */
  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      let taken: ReturnType<typeof takeModbusRtuFrame>;
      try {
        taken = takeModbusRtuFrame(this.buffer);
      } catch (error) {
        // CRC 坏了或非 Modbus 流量：缓冲已不可信，清空后让上层看到传输错误
        this.buffer = Buffer.alloc(0);
        this.onPortFailure(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      if (!taken) return;
      this.buffer = taken.rest;
      const pdu = taken.frame.subarray(1, taken.frame.length - 2);
      const waiting = this.inflight;
      if (!waiting) continue; // 无在飞事务的响应（迟到的旧帧）直接丢弃，不消费队列
      clearTimeout(waiting.timer);
      this.inflight = null;
      const queuedIndex = this.queue.indexOf(waiting);
      if (queuedIndex >= 0) this.queue.splice(queuedIndex, 1);
      waiting.resolve(pdu);
      // 当前事务完成，队列里还有就发下一个
      if (this.queue.length > 0) {
        this.inflight = this.queue[0]!;
        void this.writeHead();
      }
    }
  }

  private failHead(reason: string): void {
    const head = this.inflight ?? this.queue.shift();
    this.inflight = null;
    if (!head) return;
    clearTimeout(head.timer);
    head.reject(new Error(reason));
    this.pumpNext();
  }

  /** 当前事务失败后把下一个队头推上总线 */
  private pumpNext(): void {
    if (this.inflight || this.queue.length === 0 || !this.port) return;
    this.inflight = this.queue[0]!;
    void this.writeHead();
  }

  private onPortFailure(error: Error): void {
    const reason = error.message;
    const waiting = [...new Set([...this.queue, this.inflight].filter((item): item is PendingTransaction => item !== null))];
    this.queue.length = 0;
    this.inflight = null;
    for (const item of waiting) {
      clearTimeout(item.timer);
      item.reject(new Error(`Modbus RTU 端口 ${this.endpoint.serialPort} 失败：${reason}`));
    }
    void this.port?.close().catch(() => undefined);
    this.port = null;
    this.portPromise = null; // 下次事务重建端口
  }
}

/**
 * 生产串口工厂：serialport 是原生依赖，只在真正开 RTU 设备时动态加载。
 * 加载失败（镜像没装包或非现场部署）抛明确错误，不影响其他协议启动。
 */
async function defaultSerialPortFactory(options: SerialPortOptions): Promise<SerialPortLike> {
  try {
    const { SerialPort } = await import("serialport");
    const port = new SerialPort({
      path: options.path,
      baudRate: options.baudRate,
      dataBits: options.dataBits as 5 | 6 | 7 | 8,
      parity: options.parity,
      stopBits: options.stopBits as 1 | 2,
    });
    return {
      open: async () => {
        await new Promise<void>((resolve, reject) => {
          port.open((error) => (error ? reject(error) : resolve()));
        });
      },
      close: async () => {
        await new Promise<void>((resolve) => {
          port.close(() => resolve());
        });
      },
      write: async (frame: Buffer) => {
        await new Promise<void>((resolve, reject) => {
          port.write(frame, (error) => (error ? reject(error) : resolve()));
        });
      },
      onData: (handler) => {
        port.on("data", (chunk: Buffer) => handler(chunk));
      },
      onError: (handler) => {
        port.on("error", (error: Error) => handler(error));
      },
    };
  } catch (error) {
    throw new Error(`串口模块 serialport 不可用，无法连接 RS-485：${error instanceof Error ? error.message : String(error)}`);
  }
}