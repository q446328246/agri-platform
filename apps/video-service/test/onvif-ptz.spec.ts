import { describe, expect, it, vi } from "vitest";

import { OnvifPtzChannel, buildOnvifPtzRequest, velocityOf } from "../src/onvif-ptz-channel.js";
import type { PtzCommand } from "../src/ptz.repository.js";

function cmd(overrides: Partial<PtzCommand> = {}): PtzCommand {
  return { id: "ptz-1", cameraId: "camera-001", action: "RIGHT", speed: 5, status: "QUEUED", createdAt: "2026-12-01T00:00:00Z", ...overrides } as PtzCommand;
}

describe("ONVIF 云台动作映射", () => {
  it("方向与速度映射为归一速度分量（0~1），STOP 无分量", () => {
    expect(velocityOf({ action: "RIGHT", speed: 10 })).toEqual({ x: 1 });
    expect(velocityOf({ action: "LEFT", speed: 5 })).toEqual({ x: -0.5 });
    expect(velocityOf({ action: "UP", speed: 5 })).toEqual({ y: 0.5 });
    expect(velocityOf({ action: "DOWN", speed: 5 })).toEqual({ y: -0.5 });
    expect(velocityOf({ action: "ZOOM_IN", speed: 5 })).toEqual({ zoom: 0.5 });
    expect(velocityOf({ action: "ZOOM_OUT", speed: 5 })).toEqual({ zoom: -0.5 });
    expect(velocityOf({ action: "STOP" })).toEqual({});
  });

  it("STOP 生成 Stop 操作，方向动作生成 ContinuousMove 带速度", () => {
    const stop = buildOnvifPtzRequest({ action: "STOP" });
    expect(stop.action).toContain("/Stop");
    expect(stop.body).toContain("<Stop");
    const right = buildOnvifPtzRequest({ action: "RIGHT", speed: 10 });
    expect(right.action).toContain("/ContinuousMove");
    expect(right.body).toContain("<ContinuousMove");
    expect(right.body).toContain('x="1"');
  });
});

describe("OnvifPtzChannel.deliver", () => {
  it("按端点解析结果 POST SOAP，2xx 视为成功", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    const channel = new OnvifPtzChannel((command) => `http://cam.example.test/onvif/${command.cameraId}`, 5000, fetchImpl as any);
    const result = await channel.deliver(cmd());
    expect(result.ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://cam.example.test/onvif/camera-001");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as any).headers.soapaction).toContain("/ContinuousMove");
  });

  it("端点解析为空时不发请求，返回未配置留存", async () => {
    const fetchImpl = vi.fn();
    const channel = new OnvifPtzChannel(() => "", 5000, fetchImpl as any);
    const result = await channel.deliver(cmd());
    expect(result.ok).toBe(false);
    expect(result.message).toContain("ONVIF 端点");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("非 2xx 或网络异常返回失败与原因", async () => {
    const failing = new OnvifPtzChannel(() => "http://cam/onvif", 5000, (async () => new Response(null, { status: 503 })) as any);
    expect((await failing.deliver(cmd())).ok).toBe(false);

    const down = new OnvifPtzChannel(() => "http://cam/onvif", 5000, (async () => { throw new Error("ECONNREFUSED"); }) as any);
    const result = await down.deliver(cmd());
    expect(result.ok).toBe(false);
    expect(result.message).toContain("ECONNREFUSED");
  });
});
