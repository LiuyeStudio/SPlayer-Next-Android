import type { StreamingErrorCode } from "@shared/types/streaming";

/** 服务端请求错误，携带 HTTP 状态码或 Subsonic 错误码便于归类 */
export class StreamingRequestError extends Error {
  /** HTTP 状态码，协议层错误时存在 */
  readonly status?: number;
  /** 服务器返回的业务错误码，如 Subsonic code 40 */
  readonly code?: number;

  /**
   * @param message - 错误描述
   * @param status - HTTP 状态码
   * @param code - 服务器业务错误码
   */
  constructor(message: string, status?: number, code?: number) {
    super(message);
    this.name = "StreamingRequestError";
    this.status = status;
    this.code = code;
  }
}

/**
 * 判断是否为鉴权失败
 * @param error - 捕获的错误
 * @returns 是否需要重新登录
 */
export const isStreamingAuthError = (error: unknown): boolean =>
  error instanceof StreamingRequestError &&
  (error.status === 401 || error.status === 403 || error.code === 40);

/**
 * 判断是否为服务器未实现的端点，用于歌词等可选能力回退
 * @param error - 捕获的错误
 * @returns 端点是否不存在
 */
export const isUnsupportedEndpoint = (error: unknown): boolean =>
  error instanceof StreamingRequestError &&
  (error.status === 404 || error.status === 501 || error.code === 70);

/**
 * 把请求失败归类成界面使用的错误码
 * @param error - 捕获的错误
 * @returns 错误归类
 */
export const classifyStreamingError = (error: unknown): StreamingErrorCode => {
  if (isStreamingAuthError(error)) return "auth";
  const message = error instanceof Error ? error.message : String(error);
  if (/HTTP 401|HTTP 403|auth|token|password|credential/i.test(message)) return "auth";
  if (/network|timeout|timed out|failed to connect|unable to resolve host|ENOTFOUND/i.test(message))
    return "network";
  if (/HTTP|响应|protocol|JSON/i.test(message)) return "protocol";
  return "unknown";
};

/**
 * 取错误描述文本
 * @param error - 捕获的错误
 * @returns 可直接展示的文本
 */
export const streamingErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
