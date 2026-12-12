/**
 * KW 播放地址
 *
 * 官方 anti.s 接口对免费曲目直接回一条直链纯文本，对收费或下架曲目回
 * "refuse request!" 之类的说明文字，因此只能按「响应是不是 URL」判断成败
 */

import { kwMusicRidOf } from "@shared/utils/platformIds";
import { buildQuery, fetchText, type PlatformModule } from "../../http";

/** 取址接口地址 */
const ANTI_URL = "https://antiserver.kuwo.cn/anti.s";

/** 直链判定，接口拒绝时回的是中文说明而不是地址 */
const isUrl = (value: string): boolean => /^https?:\/\//i.test(value);

/**
 * 取播放地址
 * @param params - `{ rid }`，同时接受带 MUSIC_ 前缀的写法
 * @returns `{ code, data: { url } }`，取不到时 data 为空对象
 */
export const kwSongUrl: PlatformModule = async (params) => {
  const rid = kwMusicRidOf(String(params.rid ?? params.id ?? ""));
  if (!rid) {
    return { status: 200, body: { code: 400, data: {}, message: "rid required" } };
  }
  const query = buildQuery({ type: "convert_url", format: "mp3", response: "url", rid });
  const { text } = await fetchText(`${ANTI_URL}?${query}`);
  const url = text.trim();
  if (!isUrl(url)) {
    return { status: 200, body: { code: 200, data: {} } };
  }
  return { status: 200, body: { code: 200, data: { url } } };
};
