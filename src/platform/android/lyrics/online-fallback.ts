/**
 * 插件音源的在线歌词兜底
 *
 * Android 端音源插件普遍只声明 `musicUrl`，没有歌词动作，宿主动用网易云与 AMLL 的在线匹配补齐，
 * 结果按曲目标识暂存，避免同一首歌在切歌、预载与刷新时重复请求
 */

import type { LyricMatchResult } from "@shared/types/lyrics";
import type { MusicLyricRes } from "@shared/types/plugin";
import type { Track } from "@shared/types/player";
import type { LyricFormat } from "lyric-kit";
import { matchNeteaseByQuery } from "./netease";
import { buildTrackIdentity } from "./store";
import { searchTTMLContent } from "./ttml";

/** 逐字歌词格式，作为插件逐字歌词字段返回 */
const WORD_FORMATS: readonly LyricFormat[] = ["ttml", "lys", "qrc", "krc", "yrc"];

/** 缓存上限，超出后按写入顺序淘汰最旧的一条 */
const CACHE_LIMIT = 32;

/** 在线歌词缓存，值为 null 表示已确认无歌词，避免反复请求 */
const cache = new Map<string, MusicLyricRes | null>();

/**
 * 写入缓存并淘汰最旧记录
 * @param key - 曲目标识
 * @param value - 歌词结果，null 表示查无歌词
 */
const remember = (key: string, value: MusicLyricRes | null): void => {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
};

/**
 * 把在线匹配结果转成插件歌词形状
 * @param match - 平台在线匹配结果
 * @returns 插件歌词结果
 */
const toPluginLyric = (match: LyricMatchResult): MusicLyricRes => {
  const wordTimed = WORD_FORMATS.includes(match.format);
  return {
    lyric: match.content,
    ...(match.translation ? { tlyric: match.translation } : {}),
    ...(match.romaji ? { rlyric: match.romaji } : {}),
    ...(wordTimed ? { awlyric: match.content } : {}),
  };
};

/**
 * AMLL 社区逐字歌词兜底
 * @param track - 目标曲目
 * @returns 插件歌词结果
 */
const ttmlFallback = async (track: Track): Promise<MusicLyricRes | null> => {
  const content = await searchTTMLContent(track).catch(() => null);
  if (!content) return null;
  return { lyric: content, awlyric: content };
};

/**
 * 为当前曲目在线匹配歌词
 * @param track - 目标曲目
 * @returns 插件歌词结果，两个来源都无命中时为 null
 */
export const matchOnlineLyric = async (track: Track): Promise<MusicLyricRes | null> => {
  const key = buildTrackIdentity(track);
  if (cache.has(key)) return cache.get(key) ?? null;

  const netease = await matchNeteaseByQuery(track).catch(() => null);
  const result = netease ? toPluginLyric(netease) : await ttmlFallback(track);
  remember(key, result);
  return result;
};
