/**
 * 业务异常基类。
 *
 * 所有业务异常继承自统一基类并携带错误码，全局异常过滤器只需判断一次类型，
 * 无需为每种异常单独编写转换分支。
 */
export class BizError extends Error {
  readonly code: string;

  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = "BizError";
    this.code = code;
    this.httpStatus = httpStatus;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** 字段级校验明细 */
export type ErrorDetail = { field: string; reason: string };

/**
 * 参数校验异常，可携带字段级明细。
 * 默认错误码 SYS-400-001，与契约包错误码定义保持一致。
 */
export class ValidationError extends BizError {
  readonly details: ErrorDetail[] | undefined;

  constructor(message: string, details?: ErrorDetail[], code = "SYS-400-001") {
    super(code, message, 400);
    this.name = "ValidationError";
    this.details = details;
  }
}

/** 资源未找到异常，默认错误码 SYS-404-001 */
export class NotFoundError extends BizError {
  constructor(message: string, code = "SYS-404-001") {
    super(code, message, 404);
    this.name = "NotFoundError";
  }
}

/** 状态冲突异常，默认错误码 SYS-409-001 */
export class ConflictError extends BizError {
  constructor(message: string, code = "SYS-409-001") {
    super(code, message, 409);
    this.name = "ConflictError";
  }
}

/**
 * 把 catch 到的异常收敛为 HTTP 状态码与对外文案。
 *
 * - `BizError` 用自带 httpStatus（400/404/409/413 等），文案原样透出；
 * - JSON 解析类语法错误（服务端读请求体时抛出）仍按 400 回，且不泄露堆栈；
 * - 其余未知异常一律 500 并以固定文案对外，内部细节只进日志，防止把
 *   「连接池耗尽 / 未捕获空指针」这类内部错误错标成用户输入问题。
 */
export function toHttpError(error: unknown, fallback = "请求处理失败"): { status: number; message: string } {
  if (error instanceof BizError) return { status: error.httpStatus, message: error.message };
  if (error instanceof SyntaxError || error instanceof URIError) return { status: 400, message: error.message };
  return { status: 500, message: error instanceof Error && error.message ? error.message : fallback };
}

