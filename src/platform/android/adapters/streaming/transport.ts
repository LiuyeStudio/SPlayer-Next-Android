import { httpPlugin } from "../../plugins/http";

/** 流媒体请求超时，与桌面主进程一致 */
export const STREAMING_TIMEOUT_MS = 15_000;

/** 流媒体请求选项 */
export interface StreamingRequestInit {
  /** 请求方法 */
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** 请求头 */
  headers?: Record<string, string>;
  /** 请求体 */
  body?: string | null;
  /** 取消信号，原生插件不支持中途取消，只在请求前后检查 */
  signal?: AbortSignal;
}

/** 流媒体请求结果 */
export interface StreamingTransportResponse {
  /** HTTP 状态码，网络异常时为 0 */
  status: number;
  /** 响应头，键统一小写 */
  headers: Record<string, string>;
  /** 响应文本 */
  text: string;
}

/**
 * 通过原生 HTTP 插件发起请求
 *
 * WebView 直连媒体服务器会被 CORS 拒绝，所有服务器请求必须走这里；
 * OkHttp 已处理 gzip 与重定向，这里只负责超时与取消检查
 * @param url - 完整请求地址
 * @param init - 请求选项
 * @returns 响应状态、响应头与文本
 */
export const sendStreamingRequest = async (
  url: string,
  init: StreamingRequestInit = {},
): Promise<StreamingTransportResponse> => {
  const { signal } = init;
  signal?.throwIfAborted();
  const response = await httpPlugin.request({
    url,
    method: init.method ?? "GET",
    headers: init.headers,
    body: init.body ?? null,
    timeoutMs: STREAMING_TIMEOUT_MS,
  });
  signal?.throwIfAborted();
  return { status: response.status, headers: response.headers, text: response.body };
};

/**
 * 解析 JSON 响应体
 * @param response - 原生插件返回的响应
 * @returns 解析后的内容
 */
export const parseStreamingJson = <T>(response: StreamingTransportResponse): T => {
  if (!response.text.trim()) throw new Error("服务器返回空响应");
  try {
    return JSON.parse(response.text) as T;
  } catch {
    throw new Error("服务器返回的不是 JSON");
  }
};
