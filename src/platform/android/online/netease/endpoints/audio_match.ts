/**
 * 听歌识曲匹配接口
 *
 * 该端点由桌面实现以 GET + query 下发 AFP 指纹，不接受 weapi / api 加密体，
 * 因此直接走原生 HTTP 代理，不走 transport 的 POST 链路
 */

import { httpPlugin } from "../../../plugins/http";
import type { NeteaseResponse } from "../types";
import { numberParam, stringParam, type Query } from "../types";

/** 匹配接口地址，与桌面 electron/main/apis/netease/modules/audio_match.ts 一致 */
const MATCH_URL = "https://interface.music.163.com/api/music/audio/match";

/** 请求头，与桌面一致 */
const MATCH_HEADERS: Record<string, string> = {
  Accept: "application/json",
  Referer: "https://music.163.com/",
  "User-Agent": "Mozilla/5.0",
};

/** 请求超时毫秒，与桌面一致 */
const MATCH_TIMEOUT_MS = 8000;

/** 指纹算法标识，桌面固定为 shazam_v2 */
const ALGORITHM_CODE = "shazam_v2";

/**
 * 生成一次匹配的会话号，桌面用 8 字节随机数的十六进制串
 * @returns 16 位十六进制字符串
 */
const createSessionId = (): string => {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

/**
 * 上报音频指纹并获取匹配结果
 * @param query - audioFP（指纹字符串）与 duration（秒）
 * @returns 与其它端点一致的响应结构
 */
export const audioMatch = async (query: Query): Promise<NeteaseResponse> => {
  const params = new URLSearchParams({
    sessionId: createSessionId(),
    algorithmCode: ALGORITHM_CODE,
    duration: String(numberParam(query.duration, 0)),
    rawdata: stringParam(query.audioFP),
    times: "1",
    decrypt: "1",
  });
  const response = await httpPlugin.request({
    url: `${MATCH_URL}?${params.toString()}`,
    method: "GET",
    headers: MATCH_HEADERS,
    timeoutMs: MATCH_TIMEOUT_MS,
  });
  const body = JSON.parse(response.body) as Record<string, unknown>;
  return { status: response.status, body, setCookie: [] };
};
