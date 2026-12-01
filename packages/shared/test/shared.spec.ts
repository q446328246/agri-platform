import { describe, expect, it } from "vitest";

import {
  assertDefined,
  BizError,
  chunk,
  ConflictError,
  dayRange,
  DEFAULT_TIME_ZONE,
  hectareToMu,
  keywordHits,
  likePattern,
  muToSquareMeter,
  NotFoundError,
  omitUndefined,
  snowflakeId,
  squareMeterToMu,
  toHttpError,
  toIsoTimestamp,
  toPageResult,
  ulid,
  ValidationError,
} from "../src/index.js";

/**
 * 共享工具包的契约测试。
 * 重点覆盖单位换算与时间窗口——这两处出错不会抛异常，只会静默产出错误数值。
 */
describe("共享工具", () => {
  it("分页结果自动计算总页数并修正边界", () => {
    expect(toPageResult({ items: [1, 2], total: 5, page: 1, size: 2 }).pages).toBe(3);
    expect(toPageResult({ items: [], total: 0, page: 0, size: 0 }).page).toBe(1);
    expect(toPageResult({ items: [], total: 0, page: 0, size: 0 }).size).toBe(1);
  });

  it("数据库时间值统一转 ISO，避免本地化文本写回 SQL", () => {
    const date = new Date("2026-11-05T00:33:12.000Z");
    expect(toIsoTimestamp(date)).toBe("2026-11-05T00:33:12.000Z");
    expect(toIsoTimestamp("2026-11-05T08:33:12.000+08:00")).toBe("2026-11-05T00:33:12.000Z");
    expect(toIsoTimestamp(date.getTime())).toBe("2026-11-05T00:33:12.000Z");
    expect(toIsoTimestamp(null)).toBe("");
    expect(toIsoTimestamp(undefined)).toBe("");
    // 无法解析的字符串原样返回，保留排查线索
    expect(toIsoTimestamp("not-a-time")).toBe("not-a-time");
    // pg 返回的 Date 直接 String() 会得到带时区名称的本地化文本，必须经 toIsoTimestamp
    expect(String(date)).not.toBe("2026-11-05T00:33:12.000Z");
  });

  it("单位换算符合亩与公顷的定义", () => {
    expect(muToSquareMeter(1)).toBeCloseTo(666.6666666667, 6);
    expect(squareMeterToMu(666.6666666667)).toBeCloseTo(1, 9);
    expect(hectareToMu(1)).toBe(15);
    // 15 亩即 1 公顷，两条换算路径必须一致
    expect(muToSquareMeter(hectareToMu(1))).toBeCloseTo(10000, 6);
  });

  it("按东八区切分自然日", () => {
    const { start, end } = dayRange("2026-05-01T00:00:00Z", DEFAULT_TIME_ZONE);
    expect(Date.parse(end) - Date.parse(start)).toBe(86400000);
    expect(new Date(start).toISOString()).toBe(start);
    expect(Date.parse(start)).toBeLessThan(Date.parse(end));
    expect(() => dayRange("不是时间")).toThrow(TypeError);
  });

  it("标识生成符合约定：事件用 26 位 ULID、主键用雪花字符串", () => {
    const first = ulid();
    expect(first).toHaveLength(26);
    expect(ulid()).not.toBe(first);

    const id = snowflakeId();
    expect(id).toMatch(/^\d+$/);
    expect(BigInt(id)).toBeGreaterThan(0n);
  });

  it("工具函数在边界输入下行为明确", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(omitUndefined({ a: 1, b: undefined })).toEqual({ a: 1 });
    expect(() => assertDefined(null, "地块编码")).toThrow(BizError);
    expect(assertDefined("511723-000001-01-00001-0000-5", "地块编码")).toBe("511723-000001-01-00001-0000-5");
  });

  it("业务异常携带错误码与状态码", () => {
    const error = new ValidationError("参数不合法", [{ field: "areaMu", reason: "必须大于 0" }]);
    expect(error.code).toBe("SYS-400-001");
    expect(error.httpStatus).toBe(400);
    expect(error.details?.[0]?.field).toBe("areaMu");
  });

  it("toHttpError 按异常类型定级：BizError 用自带状态、解析错误 400、其余 500", () => {
    expect(toHttpError(new ConflictError("状态冲突"))).toEqual({ status: 409, message: "状态冲突" });
    expect(toHttpError(new NotFoundError("不存在"))).toEqual({ status: 404, message: "不存在" });
    expect(toHttpError(new ValidationError("参数非法"))).toEqual({ status: 400, message: "参数非法" });
    // 请求体 JSON 解析失败属客户端问题，仍回 400
    expect(toHttpError(new SyntaxError("Unexpected token")).status).toBe(400);
    // 未捕获的内部错误不得错标为用户输入问题
    expect(toHttpError(new Error("连接池耗尽"))).toEqual({ status: 500, message: "连接池耗尽" });
    expect(toHttpError("裸字符串失败", "请求处理失败")).toEqual({ status: 500, message: "请求处理失败" });
  });

  it("关键词检索是双模仓储的唯一口径：ILIKE 转义通配符、内存按字面量逐字段命中", () => {
    expect(likePattern("东区")).toBe("%东区%");
    // 不转义的话一个「%」就能把整表捞出来，而内存实现只会当字面量，同一个词两套结果
    expect(likePattern("100%")).toBe("%100\\%%");
    expect(likePattern("a_b")).toBe("%a\\_b%");
    expect(likePattern("c\\d")).toBe("%c\\\\d%");

    // 逐字段判定：拼起来找会让「号田」这种前一段尾巴接后一段开头的序列假命中
    expect(keywordHits("号田", ["一号", "田东区"])).toBe(false);
    expect(keywordHits("东区一号", ["东区一号田", "511723"])).toBe(true);
    // 大小写不敏感，与 ILIKE 一致；缺字段不参与匹配
    expect(keywordHits("SPRAY", ["spraying", undefined])).toBe(true);
    expect(keywordHits("x", [undefined, undefined])).toBe(false);
  });
});
