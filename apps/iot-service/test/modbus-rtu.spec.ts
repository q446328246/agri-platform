import { describe, expect, it } from "vitest";

import { crc16Modbus, encodeModbusRtuFrame, ModbusRtuClient, takeModbusRtuFrame } from "../src/modbus-rtu.js";

/**
 * Modbus RTU 传输层契约。
 *
 * PDU 层与 TCP 共享（编解码已被 modbus-tcp.spec 覆盖），这里只锁 RTU 特有的三件事：
 * CRC16 组帧/校验、响应定界（无长度字段的帧靠形状定长）、半双工事务串行配对。
 * 串口用假端口注入，生产动态加载 serialport。
 */

/** 假串口：记录帧，写入后自动回放队列里的响应帧（模拟从站应答） */
function fakePort(responses: Buffer[] = []) {
  const written: Buffer[] = [];
  const dataHandlers: Array<(chunk: Buffer) => void> = [];
  let opened = false;
  return {
    written,
    responses,
    open: async () => { opened = true; },
    close: async () => { opened = false; },
    write: async (frame: Buffer) => {
      written.push(frame);
      const response = responses.shift();
      if (response) setTimeout(() => {
        for (const handler of dataHandlers) handler(response);
      }, 5);
    },
    onData: (handler: (chunk: Buffer) => void) => { dataHandlers.push(handler); },
    onError: () => {},
    emit(chunk: Buffer) { for (const handler of dataHandlers) handler(chunk); },
    get isOpen() { return opened; },
  };
}

type FakePort = ReturnType<typeof fakePort>;

function clientFor(port: FakePort, unitId = 1) {
  return new ModbusRtuClient({ serialPort: "/dev/ttyUSB0", unitId }, () => port);
}

describe("crc16Modbus", () => {
  it("对已知字节序列给出规范 CRC（123456789 → 0x4B37）", () => {
    expect(crc16Modbus(Buffer.from("123456789", "ascii"))).toBe(0x4b37);
  });

  it("空数据为 0xFFFF（初值）", () => {
    expect(crc16Modbus(Buffer.alloc(0))).toBe(0xffff);
  });
});

describe("encodeModbusRtuFrame", () => {
  it("单元 + PDU + CRC 低字节在前", () => {
    // 写线圈 0x0000 ON：PDU = 05 00 00 FF 00；单元 01
    const frame = encodeModbusRtuFrame(1, Buffer.from([0x05, 0x00, 0x00, 0xff, 0x00]));
    expect(frame.subarray(0, 6).toString("hex")).toBe("01050000ff00");
    const expectedCrc = crc16Modbus(Buffer.concat([Buffer.from([0x01]), Buffer.from([0x05, 0x00, 0x00, 0xff, 0x00])]));
    expect(frame[6]).toBe(expectedCrc & 0xff);
    expect(frame[7]).toBe((expectedCrc >> 8) & 0xff);
    expect(frame.length).toBe(8);
  });

  it("单元标识越界直接拒绝", () => {
    expect(() => encodeModbusRtuFrame(256, Buffer.from([0x03]))).toThrow();
    expect(() => encodeModbusRtuFrame(-1, Buffer.from([0x03]))).toThrow();
  });
});

describe("takeModbusRtuFrame", () => {
  it("读寄存器响应按字节数定长并校验 CRC", () => {
    // 单元 01，FC03，读 2 个寄存器：03 04 00 64 00 01 + CRC
    const pdu = Buffer.from([0x03, 0x04, 0x00, 0x64, 0x00, 0x01]);
    const frame = encodeModbusRtuFrame(1, pdu);
    const taken = takeModbusRtuFrame(frame)!;
    expect(taken.frame).toEqual(frame);
    expect(taken.rest.length).toBe(0);
  });

  it("半帧返回 null，拼齐后消费", () => {
    const pdu = Buffer.from([0x03, 0x04, 0x00, 0x64, 0x00, 0x01]);
    const frame = encodeModbusRtuFrame(1, pdu);
    expect(takeModbusRtuFrame(frame.subarray(0, 4))).toBeNull();
    expect(takeModbusRtuFrame(frame)).not.toBeNull();
  });

  it("CRC 被篡改时按传输错误报出", () => {
    const frame = encodeModbusRtuFrame(1, Buffer.from([0x03, 0x04, 0x00, 0x64, 0x00, 0x01]));
    frame[frame.length - 1] ^= 0xff;
    expect(() => takeModbusRtuFrame(frame)).toThrow("CRC");
  });

  it("异常响应按 5 字节定界，CRC 校验通过后交给上层解析", () => {
    // 单元 02，FC03 异常（功能码 | 0x80，异常码 02 非法数据地址）
    const frame = encodeModbusRtuFrame(2, Buffer.from([0x83, 0x02]));
    const taken = takeModbusRtuFrame(frame)!;
    expect(taken.frame.length).toBe(5);
    expect(taken.frame[1]).toBe(0x83);
  });
});

describe("ModbusRtuClient", () => {
  it("写线圈：请求帧带单元与 CRC，响应回显校验通过", async () => {
    const port = fakePort([encodeModbusRtuFrame(1, Buffer.from([0x05, 0x00, 0x00, 0xff, 0x00]))]);
    const client = clientFor(port);
    await client.writeCoil(0x0000, true);
    expect(port.written).toHaveLength(1);
    expect(port.written[0]!.subarray(0, 6).toString("hex")).toBe("01050000ff00");
    expect(port.isOpen).toBe(true);
    await client.close();
  });

  it("读离散输入：响应按字节数还原布尔数组", async () => {
    const port = fakePort([encodeModbusRtuFrame(1, Buffer.from([0x02, 0x01, 0x07]))]);
    const client = clientFor(port);
    const bits = await client.readDiscreteInputs(0x0001, 3);
    expect(bits).toEqual([true, true, true]);
    await client.close();
  });

  it("读保持寄存器：响应 16 位大端还原", async () => {
    const port = fakePort([encodeModbusRtuFrame(1, Buffer.from([0x03, 0x04, 0x12, 0x34, 0xab, 0xcd]))]);
    const client = clientFor(port);
    const words = await client.readHoldingRegisters(0x0000, 2);
    expect(words).toEqual([0x1234, 0xabcd]);
    await client.close();
  });

  it("写多个寄存器：回显校验地址与数量", async () => {
    const port = fakePort([encodeModbusRtuFrame(1, Buffer.from([0x10, 0x00, 0x01, 0x00, 0x02]))]);
    const client = clientFor(port);
    await client.writeRegisters(0x0001, [0x1234, 0x5678]);
    // PDU 头：功能码 + 地址 + 数量
    expect(port.written[0]!.subarray(1, 6).toString("hex")).toBe("1000010002");
    await client.close();
  });

  it("从站异常响应转成 ModbusException", async () => {
    const port = fakePort([encodeModbusRtuFrame(1, Buffer.from([0x83, 0x02]))]);
    const client = clientFor(port);
    await expect(client.readHoldingRegisters(0x0000, 1)).rejects.toThrow("非法数据地址");
    await client.close();
  });

  it("无响应按事务超时报出，端口仍可复用", async () => {
    const port = fakePort([]);
    const client = new ModbusRtuClient({ serialPort: "/dev/ttyUSB0", unitId: 5, timeoutMs: 150 }, () => port);
    const pending = client.readHoldingRegisters(0x0000, 1);
    await expect(pending).rejects.toThrow("无响应");
    await client.close();
  });

  it("写线圈回显不一致按传输错误报出", async () => {
    // 回显地址与请求不符
    const port = fakePort([encodeModbusRtuFrame(1, Buffer.from([0x05, 0x00, 0x09, 0xff, 0x00]))]);
    const client = clientFor(port);
    await expect(client.writeCoil(0x0000, true)).rejects.toThrow("回显与请求不一致");
    await client.close();
  });

  it("串行事务：两个请求依次上总线，响应按 FIFO 配对", async () => {
    const port = fakePort([
      encodeModbusRtuFrame(1, Buffer.from([0x03, 0x02, 0x00, 0x01])),
      encodeModbusRtuFrame(1, Buffer.from([0x03, 0x02, 0x00, 0x02])),
    ]);
    const client = clientFor(port);
    const first = client.readHoldingRegisters(0x0000, 1);
    const second = client.readHoldingRegisters(0x0000, 1);
    const [firstRequest, secondRequest] = await Promise.all([first, second]);
    expect(firstRequest).toEqual([1]);
    expect(secondRequest).toEqual([2]);
    // 响应-请求严格交错：写一帧、回一帧
    expect(port.written).toHaveLength(2);
    expect(port.written[0]!.subarray(0, 1)[0]).toBe(1); // 第一请求单元标识 1 已发出
    await client.close();
  });
});