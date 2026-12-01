import type { PtzAction, PtzCommand } from "./ptz.repository.js";
import type { PtzChannel } from "./ptz-channel.js";

/**
 * ONVIF 云台通道。
 *
 * 摄像机球机普遍支持 ONVIF PTZ：平台直接按 ONVIF 规范发 SOAP `ContinuousMove`/`Stop`，
 * 不依赖厂商 SDK。厂商差异被挡在这一层，业务侧仍只按 LEFT/RIGHT/UP/DOWN/ZOOM_IN/ZOOM_OUT/STOP
 * 下发。端点可由共享模板（`PTZ_ONVIF_ENDPOINT`，含 {cameraId} 占位）或逐台回调解析。
 *
 * 安全与联调：ONVIF 端点与凭据属现场条件（B 类）；本通道只负责把指令转成合规 SOAP，
 * 真实云台到位后按本层协议联调即可，业务代码不动。
 */

/** ONVIF PTZ 动作 → ContinuousMove 的 x/y/zoom 速度（正负号按 ONVIF 约定：右/上/放大为正） */
const VELOCITY_BY_ACTION: Record<Exclude<PtzAction, "STOP">, { x?: number; y?: number; zoom?: number }> = {
  LEFT: { x: -1 },
  RIGHT: { x: 1 },
  UP: { y: 1 },
  DOWN: { y: -1 },
  ZOOM_IN: { zoom: 1 },
  ZOOM_OUT: { zoom: -1 },
};

/** 把云台动作映射为归一速度分量；speed（1~10）按比例缩放到 0~1 */
export function velocityOf(command: Pick<PtzCommand, "action" | "speed">): { x?: number; y?: number; zoom?: number } {
  if (command.action === "STOP") return {};
  const base = VELOCITY_BY_ACTION[command.action];
  const scale = Math.max(0.1, Math.min(1, (command.speed ?? 5) / 10));
  const out: { x?: number; y?: number; zoom?: number } = {};
  if (base.x !== undefined) out.x = base.x * scale;
  if (base.y !== undefined) out.y = base.y * scale;
  if (base.zoom !== undefined) out.zoom = base.zoom * scale;
  return out;
}

/** 构造 ONVIF PTZ SOAP 请求体与 SOAPAction；STOP 走 Stop 操作，其余走 ContinuousMove */
export function buildOnvifPtzRequest(command: Pick<PtzCommand, "action" | "speed">): { action: string; body: string } {
  const profileToken = "profile_1";
  if (command.action === "STOP") {
    return {
      action: "http://www.onvif.org/ver20/ptz/wsdl/Stop",
      body: `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><Stop xmlns="http://www.onvif.org/ver20/ptz/wsdl"><ProfileToken>${profileToken}</ProfileToken><PanTilt>true</PanTilt><Zoom>true</Zoom></Stop></s:Body></s:Envelope>`,
    };
  }
  const v = velocityOf(command);
  const parts: string[] = [];
  if (v.x !== undefined || v.y !== undefined) parts.push(`<PanTilt xmlns="http://www.onvif.org/ver10/schema" x="${v.x ?? 0}" y="${v.y ?? 0}"/>`);
  if (v.zoom !== undefined) parts.push(`<Zoom xmlns="http://www.onvif.org/ver10/schema" x="${v.zoom}"/>`);
  return {
    action: "http://www.onvif.org/ver20/ptz/wsdl/ContinuousMove",
    body: `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><ContinuousMove xmlns="http://www.onvif.org/ver20/ptz/wsdl"><ProfileToken>${profileToken}</ProfileToken><Velocity>${parts.join("")}</Velocity></ContinuousMove></s:Body></s:Envelope>`,
  };
}

export type OnvifEndpointResolver = (command: PtzCommand) => string | Promise<string>;

export class OnvifPtzChannel implements PtzChannel {
  readonly configured = true;

  constructor(
    private readonly resolveEndpoint: OnvifEndpointResolver,
    private readonly timeoutMs = 5000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async deliver(command: PtzCommand): Promise<{ ok: boolean; message: string }> {
    const endpoint = await Promise.resolve(this.resolveEndpoint(command));
    if (!endpoint) {
      return { ok: false, message: "未解析到该摄像机的 ONVIF 端点，指令已留存待重试" };
    }
    const { action, body } = buildOnvifPtzRequest(command);
    try {
      const response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: { "content-type": 'application/soap+xml; charset=utf-8', soapaction: action },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      return response.ok
        ? { ok: true, message: `ONVIF 云台已接收（${response.status}）` }
        : { ok: false, message: `ONVIF 云台返回 ${response.status}` };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "ONVIF 云台不可达" };
    }
  }
}
