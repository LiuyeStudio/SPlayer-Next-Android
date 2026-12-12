/**
 * 非网易云平台共用的请求出口
 *
 * 与网易云一致只走原生 HTTP 插件（OkHttp + 持久 CookieJar），渲染层不使用 fetch，
 * WebView 里的跨域会被拦。这里只负责超时、状态码与响应体解析，
 * 参数拼装与签名由各平台端点自己实现
 */

import { httpPlugin } from "../plugins/http";

/** 在线平台请求超时时间，与网易云的 weapi 通道保持一致 */
const REQUEST_TIMEOUT_MS = 20000;

/** 平台接口失败，字段与主进程的 ApiCallResponse 对齐 */
export class PlatformRequestError extends Error {
  /** HTTP 状态码 */
  readonly status: number;
  /** 响应的原始片段，便于定位风控与签名问题 */
  readonly body: Record<string, unknown>;

  /**
   * @param message - 错误描述
   * @param status - HTTP 状态码
   * @param body - 响应片段
   */
  constructor(message: string, status: number, body: Record<string, unknown> = {}) {
    super(message);
    this.name = "PlatformRequestError";
    this.status = status;
    this.body = body;
  }
}

/** 平台接口返回包装，与非网易云主进程模块的 { status, body } 保持一致 */
export interface PlatformResponse {
  status: number;
  body: Record<string, unknown>;
}

/** 单个平台接口实现 */
export type PlatformModule = (params: Record<string, unknown>) => Promise<PlatformResponse>;

/** 各平台搜索接口共用的移动端 UA，接口会按 UA 返回不同的字段集 */
export const MOBILE_UA =
  "Mozilla/5.0 (Linux; U; Android 11.0.0; zh-cn; MI 11 Build/OPR1.170623.032) " +
  "AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30";

/**
 * 按接口要求拼接查询串
 * @param params - 查询参数，值为 undefined 或空串时跳过
 * @returns 已编码的查询串
 */
export const buildQuery = (params: Record<string, string | number | undefined>): string =>
  Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join("&");

/**
 * 读取纯文本响应
 * @param url - 目标地址
 * @param headers - 额外请求头
 * @returns 状态码与响应文本
 */
export const fetchText = async (
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; text: string }> => {
  const response = await httpPlugin.request({
    url,
    method: "GET",
    headers: { "User-Agent": MOBILE_UA, ...headers },
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  if (response.status >= 400) {
    throw new PlatformRequestError(`接口返回 ${response.status}`, response.status);
  }
  return { status: response.status, text: response.body ?? "" };
};

/**
 * 读取 JSON 响应
 * @param url - 目标地址
 * @param headers - 额外请求头
 * @returns 状态码与解析后的响应体
 */
export const fetchJson = async (
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const { status, text } = await fetchText(url, headers);
  try {
    const body = JSON.parse(text) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("响应不是对象");
    }
    return { status, body: body as Record<string, unknown> };
  } catch {
    throw new PlatformRequestError("接口响应不是合法 JSON", status, { text: text.slice(0, 200) });
  }
};
