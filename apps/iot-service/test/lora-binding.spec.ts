import { describe, expect, it } from "vitest";

import { decodeLoraUplink, parseLoraBinding } from "../src/lora-binding.js";

/**
 * LoRa 上行解码契约。
 *
 * Cayenne LPP 帧逐信道「通道号+功能码+载荷」；解码器内置温湿度/气压口径，
 * 信道映射可覆盖（墒情厂商把模拟信道当土壤水分）。RAW 画像直接透传 NS 解码的 object。
 * EUI 对不上或帧为空不落库，join 事件只回joined标记。
 */

const DEVICE = { id: "device-lora-001", binding: parseLoraBinding({ devEui: "AABBCCDD" }) };

/** 已知 Cayenne LPP 帧：信道 1 温度 -5.5°C，信道 2 湿度 66.5% */
function cayenneTempHumidity(): string {
  // 信道 1, 类型 0x67(温度), 值 -55 (0xFFC9)
  const temp = Buffer.from([0x01, 0x67, 0xff, 0xc9]);
  // 信道 2, 类型 0x68(湿度), 值 133 (133*0.5=66.5%)
  const hum = Buffer.from([0x02, 0x68, 0x85]);
  return Buffer.concat([temp, hum]).toString("hex");
}

describe("parseLoraBinding", () => {
  it("devEui 必填且为 8/16 位十六进制，大小写归一", () => {
    expect(parseLoraBinding({ devEui: "AaBbCcDd" })).toEqual({ devEui: "aabbccdd", profile: "CAYENNE_LPP" });
    expect(parseLoraBinding({ devEui: "0011223344556677" })).toMatchObject({ devEui: "0011223344556677" });
    expect(() => parseLoraBinding({})).toThrow("devEui");
    expect(() => parseLoraBinding({ devEui: "12345" })).toThrow("devEui");
  });

  it("画像缺省 CAYENNE_LPP，非法画像拒绝", () => {
    expect(parseLoraBinding({ devEui: "AABBCCDD" }).profile).toBe("CAYENNE_LPP");
    expect(() => parseLoraBinding({ devEui: "AABBCCDD", profile: "MAGIC" })).toThrow("CAYENNE_LPP");
  });

  it("信道映射校验：metric 必填、倍率须为正数", () => {
    expect(() => parseLoraBinding({ devEui: "AABBCCDD", channelMap: { "1": { metric: "soilMoisture" } } }))
      .not.toThrow();
    expect(() => parseLoraBinding({ devEui: "AABBCCDD", channelMap: { "1": {} } })).toThrow("metric");
    expect(() => parseLoraBinding({ devEui: "AABBCCDD", channelMap: { "1": { metric: "x", scale: 0 } } })).toThrow("倍率");
  });
});

describe("decodeLoraUplink Cayenne LPP", () => {
  it("温度走内置口径（信道 1 → airTemperature，0.1°C 定点）", () => {
    const raw = { devEui: "AABBCCDD", payloadHex: cayenneTempHumidity(), rxTime: "2026-12-02T04:00:00.000Z" };
    const decoded = decodeLoraUplink(raw, DEVICE);
    expect(decoded.joined).toBe(false);
    expect(decoded.fields).toEqual([
      { metric: "airTemperature", value: -5.5, unit: "°C", recordedAt: "2026-12-02T04:00:00.000Z" },
      { metric: "airHumidity", value: 66.5, unit: "%", recordedAt: "2026-12-02T04:00:00.000Z" },
    ]);
  });

  it("通道号大写 EUI 与帧小写等价", () => {
    const decoded = decodeLoraUplink({ devEui: "aabbccdd", payloadHex: cayenneTempHumidity() }, DEVICE);
    expect(decoded.fields).toHaveLength(2);
  });

  it("帧 EUI 与台账不符时丢弃", () => {
    const decoded = decodeLoraUplink({ devEui: "OTHER123", payloadHex: cayenneTempHumidity() }, DEVICE);
    expect(decoded.fields).toEqual([]);
  });

  it("信道映射覆盖内置口径：模拟信道改判墒情", () => {
    const binding = parseLoraBinding({ devEui: "AABBCCDD", channelMap: { "1": { metric: "soilMoisture", scale: 0.1, unit: "%" } } });
    // 信道 1, 类型 0x01(模拟), 值 300 (300*0.1=30%)
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", payloadHex: "0101 012C".replace(/\s/g, "") }, { id: DEVICE.id, binding });
    expect(decoded.fields).toEqual([{ metric: "soilMoisture", value: 30, unit: "%", recordedAt: expect.any(String) }]);
  });

  it("rxTime 非法时回退当前时间", () => {
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", payloadHex: cayenneTempHumidity(), rxTime: "not-a-time" }, DEVICE);
    expect(decoded.fields[0]?.recordedAt).toBeTruthy();
  });

  it("空气湿度内置口径：信道 105 → airHumidity 0.5% 粒度", () => {
    // 信道 105(0x69), 类型 0x68(湿度), 值 100 → 50%
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", payloadHex: "696864" }, DEVICE);
    expect(decoded.fields).toEqual([{ metric: "airHumidity", value: 50, unit: "%", recordedAt: expect.any(String) }]);
  });

  it("join 事件只回 joined 标记不落时序", () => {
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", event: "join" }, DEVICE);
    expect(decoded.joined).toBe(true);
    expect(decoded.fields).toEqual([]);
  });

  it("未知功能码的帧不整帧丢弃，后续信道仍解析", () => {
    // 信道 9 未知功能码 0x77（0 字节载荷，跳过信道头）+ 信道 1 温度 + 信道 2 湿度
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", payloadHex: "0977" + cayenneTempHumidity() }, DEVICE);
    expect(decoded.fields).toHaveLength(2); // 温度+湿度仍解出
  });
});

describe("decodeLoraUplink RAW", () => {
  it("object 字段直接透传为遥测指标", () => {
    const binding = parseLoraBinding({ devEui: "AABBCCDD", profile: "RAW" });
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", object: { soilMoisture: 24.6, airTemperature: 18.4 } }, { id: DEVICE.id, binding });
    expect(decoded.fields).toEqual([
      { metric: "soilMoisture", value: 24.6, recordedAt: expect.any(String) },
      { metric: "airTemperature", value: 18.4, recordedAt: expect.any(String) },
    ]);
  });

  it("object 里的非数值字段跳过", () => {
    const binding = parseLoraBinding({ devEui: "AABBCCDD", profile: "RAW" });
    const decoded = decodeLoraUplink({ devEui: "AABBCCDD", object: { foo: "bar", value: 12 } }, { id: DEVICE.id, binding });
    expect(decoded.fields).toEqual([{ metric: "value", value: 12, recordedAt: expect.any(String) }]);
  });
});