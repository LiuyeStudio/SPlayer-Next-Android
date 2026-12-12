/**
 * MG 歌曲搜索
 *
 * jadeite 的 v3 搜索要带签名头：sign = md5(关键词 + 两段固定盐 + deviceId + 时间戳)，
 * 关键词参与签名但请求体里传的是原始文本，两者必须一致；
 * 返回的 resultList 是按内容类型分组的二维数组，歌曲在各组里平铺
 */

import type { MgSearchResponse } from "@shared/types/platform/migu";
import { buildQuery, fetchJson, MOBILE_UA, type PlatformModule } from "../../http";
import { md5 } from "../md5";

/** 搜索接口地址 */
const SEARCH_URL = "https://jadeite.migu.cn/music_search/v3/search/searchAll";

/** 盐值与固定的设备标识，签名必须与之一致 */
const SIGN_SALT_A = "6cdc72a439cef99a3418d2a78aa28c73";
const SIGN_SALT_B = "yyapp2d16148780a1dcc7408e06336b98cfd50";
const DEVICE_ID = "963B7AA0D21511ED807EE5846EC87D20";

/** 只搜歌曲，其余内容类型关掉以减少响应体积 */
const SEARCH_SWITCH = JSON.stringify({
  song: 1,
  album: 0,
  singer: 0,
  tagSong: 1,
  mvSong: 0,
  bestShow: 1,
  songlist: 0,
  lyricSong: 0,
});

/** 引擎侧缺省每页条数，与参考实现一致 */
const DEFAULT_LIMIT = 20;

/** 失败响应里用于排查的说明字段 */
const INFO_MAX_LENGTH = 200;

/**
 * 生成接口要求的签名
 * @param keyword - 搜索关键词，与请求参数里的 text 一致
 * @param time - 毫秒时间戳字符串
 * @returns md5 签名
 */
export const mgSignature = (keyword: string, time: string): string =>
  md5(`${keyword}${SIGN_SALT_A}${SIGN_SALT_B}${DEVICE_ID}${time}`);

/**
 * 搜索歌曲
 * @param params - `{ keywords, page, limit }`，page 从 1 起
 * @returns `{ code, total, songs }`，字段与 KG 的 search 接口对齐
 */
export const mgSearch: PlatformModule = async (params) => {
  const keywords = String(params.keywords ?? "").trim();
  if (!keywords) {
    return { status: 200, body: { code: 400, total: 0, songs: [], message: "keywords required" } };
  }
  const page = Math.max(1, Number(params.page ?? 1) || 1);
  const limit = Math.max(1, Number(params.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT);
  const time = String(Date.now());
  const query = buildQuery({
    isCorrect: 0,
    isCopyright: 1,
    searchSwitch: SEARCH_SWITCH,
    pageSize: limit,
    text: keywords,
    pageNo: page,
    sort: 0,
    sid: "USS",
  });
  const { status, body } = await fetchJson(`${SEARCH_URL}?${query}`, {
    uiVersion: "A_music_3.6.1",
    deviceId: DEVICE_ID,
    timestamp: time,
    sign: mgSignature(keywords, time),
    channel: "0146921",
    "User-Agent": MOBILE_UA,
  });
  const payload = body as MgSearchResponse;
  if (payload.code !== "000000") {
    return {
      status: 200,
      body: {
        code: 500,
        total: 0,
        songs: [],
        message: `咪咕搜索失败：${(payload.info ?? "未知原因").slice(0, INFO_MAX_LENGTH)}`,
      },
    };
  }
  const groups = payload.songResultData?.resultList ?? [];
  const songs = groups.flat();
  const total = Number(payload.songResultData?.totalCount ?? 0) || songs.length;
  return { status, body: { code: 200, total, songs } };
};
