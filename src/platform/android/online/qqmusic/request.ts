/**
 * QQ 音乐请求层
 *
 * 走 fcg JSON 协议，搜索必须发到带 zzc 签名的 musics.fcg；
 * 会话凭据在原生 cookie 罐里，这里不拼 Cookie 与 authst
 */

import { httpPlugin } from "../../plugins/http";
import { PlatformRequestError } from "../http";
import { QM_API_URL, QM_HEADERS, QM_SIGN_URL, getCommonParams } from "./config";
import { signMusicsFcg } from "./crypto";

/** 与在线平台其他通道一致的超时时间 */
const REQUEST_TIMEOUT_MS = 20000;

/** fcg 响应的外层结构，业务数据在 request.data 里 */
export interface FcgResponse {
  code?: number;
  request?: { code?: number; data?: unknown };
  [key: string]: unknown;
}

/** 一次 fcg 请求的可选项 */
export interface QMRequestOptions {
  /** 是否走 zzc 签名的 musics.fcg，搜索接口必须开启 */
  signed?: boolean;
  /** 覆盖公共参数，例如搜索要把 tmeAppID 换成概念版 */
  comm?: Record<string, unknown>;
  /** 额外请求头 */
  headers?: Record<string, string>;
}

/**
 * 发送一次 fcg POST
 * @param body - 完整请求体
 * @param signed - 是否走签名入口
 * @param headers - 额外请求头
 * @returns 解析后的响应外层
 */
export const qmPost = async (
  body: Record<string, unknown>,
  signed = false,
  headers: Record<string, string> = {},
): Promise<FcgResponse> => {
  const payload = JSON.stringify(body);
  const url = signed ? `${QM_SIGN_URL}?sign=${signMusicsFcg(payload)}` : QM_API_URL;
  const response = await httpPlugin.request({
    url,
    method: "POST",
    headers: { ...QM_HEADERS, ...headers },
    body: payload,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  if (response.status >= 400) {
    throw new PlatformRequestError(`QQ 音乐接口返回 ${response.status}`, response.status);
  }
  const parsed = JSON.parse(response.body || "{}") as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PlatformRequestError("QQ 音乐接口响应不是对象", response.status, {
      text: (response.body ?? "").slice(0, 200),
    });
  }
  return parsed as FcgResponse;
};

/**
 * 发送一次 fcg 业务请求并取出 request.data
 * @param module - 业务 module，如 music.search.SearchCgiService
 * @param method - 业务 method，如 DoSearchForQQMusicLite
 * @param param - 业务参数
 * @param options - 签名与公共参数覆盖
 * @returns request.data 的业务数据段
 */
export const qmRequest = async <T = unknown>(
  module: string,
  method: string,
  param: Record<string, unknown>,
  options: QMRequestOptions = {},
): Promise<T> => {
  const body = {
    comm: { ...getCommonParams(), ...(options.comm ?? {}) },
    request: { module, method, param },
  };
  const data = await qmPost(body, options.signed, options.headers);
  const outerCode = data.code ?? 0;
  const innerCode = data.request?.code ?? 0;
  if (outerCode !== 0 || innerCode !== 0) {
    throw new PlatformRequestError(`QQ 音乐接口错误：outer=${outerCode} inner=${innerCode}`, 200, {
      code: innerCode || outerCode,
    });
  }
  return data.request?.data as T;
};
