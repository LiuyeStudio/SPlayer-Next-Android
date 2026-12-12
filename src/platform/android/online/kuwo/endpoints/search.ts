/**
 * KW 歌曲搜索
 *
 * 走搜索页的 r.s 接口：pn 从 0 起，与宿主 1 起的分页差 1；
 * 结果里 TOTAL 是命中总数，SHOW 是本次实际返回条数（被风控时为 0）
 */

import type { KwSearchResponse } from "@shared/types/platform/kuwo";
import { buildQuery, fetchText, type PlatformModule } from "../../http";

/** 搜索接口地址 */
const SEARCH_URL = "https://search.kuwo.cn/r.s";

/** 接口要求的固定客户端参数，缺任何一项都会退化成旧字段集或直接拒绝 */
const CLIENT_PARAMS: Record<string, string> = {
  client: "kt",
  uid: "794762570",
  ver: "kwplayer_ar_9.2.2.1",
  vipver: "1",
  show_copyright_off: "1",
  newver: "1",
  ft: "music",
  cluster: "0",
  strategy: "2012",
  encoding: "utf8",
  rformat: "json",
  vermerge: "1",
  mobi: "1",
};

/** 引擎侧缺省每页条数，与参考实现一致 */
const DEFAULT_LIMIT = 30;

/**
 * 搜索歌曲
 * @param params - `{ keywords, page, limit }`，page 从 1 起
 * @returns `{ code, total, songs }`，字段与 KG 的 search 接口对齐
 */
export const kwSearch: PlatformModule = async (params) => {
  const keywords = String(params.keywords ?? "").trim();
  if (!keywords) {
    return { status: 200, body: { code: 400, total: 0, songs: [], message: "keywords required" } };
  }
  const page = Math.max(1, Number(params.page ?? 1) || 1);
  const limit = Math.max(1, Number(params.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT);
  const query = buildQuery({ ...CLIENT_PARAMS, all: keywords, pn: page - 1, rn: limit });
  const { status, text } = await fetchText(`${SEARCH_URL}?${query}`);
  const payload = JSON.parse(text) as KwSearchResponse;
  const songs = Array.isArray(payload.abslist) ? payload.abslist : [];
  const total = Number(payload.TOTAL ?? 0) || songs.length;
  return { status, body: { code: 200, total, songs } };
};
