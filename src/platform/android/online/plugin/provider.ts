/**
 * 插件驱动的 QQ 音乐 / 酷狗平台
 *
 * 这两个平台在 Android 上没有官方接口，也没有移植签名算法，能力完全由已安装的
 * 音源插件提供：search 走 musicSearch，播放取址走 musicUrl。插件给不出的接口
 * 一律返回可识别的 404，由上层按失败处理，不伪造数据
 */

import { searchPluginPlatform } from "./search";
import { PLUGIN_PLATFORM_LABEL, type PluginPlatform, type PluginPlatformResponse } from "./types";
import { buildSongUrlBody, resolvePluginMusicUrl } from "./url";

/** 能映射到插件动作的接口名 */
export const PLUGIN_PLATFORM_METHODS: readonly string[] = ["search", "song_url", "music_url"];

/** 通过插件 musicUrl 取址的接口名，song_url_v1 是渲染层沿用的旧别名 */
const URL_METHODS = new Set(["song_url", "music_url", "song_url_v1"]);

/** 渲染层搜索的 type：0 是单曲，8 / 9 / 2 分别是专辑 / 歌手 / 歌单，插件只有单曲搜索 */
const SONG_SEARCH_TYPE = 0;

/**
 * 组装可识别的失败响应
 * @param message - 说明为何无法完成
 * @returns 404 响应
 */
const notSupported = (message: string): PluginPlatformResponse => ({
  status: 404,
  body: { code: 404, message },
});

/**
 * 调用插件驱动的平台接口
 * @param platform - 在线平台
 * @param name - 接口名
 * @param params - 接口参数
 * @returns 状态码与响应体
 */
export const callPluginPlatform = async (
  platform: PluginPlatform,
  name: string,
  params: Record<string, unknown> = {},
): Promise<PluginPlatformResponse> => {
  const label = PLUGIN_PLATFORM_LABEL[platform];
  if (name === "search") {
    const type = Number(params.type ?? SONG_SEARCH_TYPE);
    if (type !== SONG_SEARCH_TYPE) {
      return notSupported(
        `${label} 的 ${name}（type=${type}）需要官方接口，音源插件只提供单曲搜索`,
      );
    }
    const body = await searchPluginPlatform(platform, params);
    if (body) return { status: 200, body };
    return notSupported(`${label} 搜索需要已启用的音源插件提供 musicSearch 能力`);
  }
  if (URL_METHODS.has(name)) {
    const url = await resolvePluginMusicUrl(platform, params);
    if (url) return { status: 200, body: buildSongUrlBody(platform, url, params) };
    return notSupported(`${label} 取址失败：没有音源插件返回可用直链`);
  }
  return notSupported(`${label} 的 ${name} 接口无法由音源插件实现`);
};
