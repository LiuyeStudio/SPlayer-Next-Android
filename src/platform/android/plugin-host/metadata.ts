/**
 * 插件歌词 / 封面匹配
 *
 * 语义对齐 `electron/main/plugins/metadata.ts`：先定位插件的音乐信息，再调用 musicLyric / musicPic
 */

import type {
  MusicLyricRes,
  MusicPicRes,
  PluginMatchCoverArgs,
  PluginMatchLyricArgs,
} from "@shared/types/plugin";
import type { Track } from "@shared/types/player";
import { matchOnlineLyric } from "../lyrics/online-fallback";
import { callOn, type PluginRuntime } from "./runtime";

/** 平台源到插件音源的映射 */
const PLATFORM_TO_PLUGIN_SOURCE: Record<string, string> = {
  netease: "wy",
  qqmusic: "tx",
  kugou: "kg",
};

/** 脚本返回的搜索候选 */
interface SearchCandidate {
  id?: string;
  name?: string;
  singer?: string;
  album?: string;
  durationMs?: number;
  extra?: Record<string, unknown>;
}

/**
 * 归一化文本用于比较
 * @param value - 原始文本
 * @returns 归一化结果
 */
const normalize = (value: string): string =>
  value.toLowerCase().replace(/[\s\-_.·()（）[\]【】]/g, "");

/**
 * 从候选中挑选最匹配的一条
 * @param candidates - 候选列表
 * @param track - 目标曲目
 * @returns 最佳候选，无匹配时为 null
 */
const pickBestCandidate = (candidates: SearchCandidate[], track: Track): SearchCandidate | null => {
  const title = normalize(track.title ?? "");
  let best: SearchCandidate | null = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    if (!candidate?.name) continue;
    const sameTitle = normalize(candidate.name) === title;
    const durationDiff = Math.abs(Number(candidate.durationMs ?? 0) - Number(track.duration ?? 0));
    const score = (sameTitle ? 100 : 0) + Math.max(0, 60 - durationDiff / 1000);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return bestScore > 0 ? best : null;
};

/**
 * 定位插件可用的音乐信息
 * @param runtime - 插件运行时
 * @param source - 音源标识
 * @param track - 目标曲目
 * @returns 音乐信息，无法定位时为 null
 */
const findMusicInfo = async (
  runtime: PluginRuntime,
  source: string,
  track: Track,
): Promise<Record<string, unknown> | null> => {
  if (track.source === "plugin") {
    const info = track.plugin;
    if (info && info.pluginId === runtime.manifest.id && info.source === source) {
      return info.musicInfo as unknown as Record<string, unknown>;
    }
    return null;
  }

  if (PLATFORM_TO_PLUGIN_SOURCE[track.source] === source) {
    const singer = (track.artists ?? []).map((artist) => artist.name).join("/");
    return {
      songmid: track.id,
      id: track.id,
      name: track.title,
      singer,
      album: track.album?.name,
      durationMs: track.duration,
    };
  }

  const keyword = `${track.title} ${(track.artists ?? []).map((artist) => artist.name).join(" ")}`
    .trim()
    .slice(0, 200);
  if (!keyword) return null;

  const result = (await callOn(runtime, "musicSearch", { source, keyword })) as
    { list?: SearchCandidate[] } | undefined;
  const candidates = Array.isArray(result?.list) ? result.list : [];
  const best = pickBestCandidate(candidates, track);
  if (!best) return null;
  return best.extra ?? (best as unknown as Record<string, unknown>);
};

/**
 * 匹配插件歌词
 *
 * 插件未声明歌词动作或没取到词时，改由宿主的在线匹配兜底
 * @param args - 匹配参数
 * @param runtime - 插件运行时
 * @returns 匹配结果
 */
export const matchPluginLyric = async (
  args: PluginMatchLyricArgs,
  runtime: PluginRuntime,
): Promise<{ ok: boolean; data?: MusicLyricRes; error?: string }> => {
  if (runtime.status.state !== "ready") {
    return { ok: false, error: "plugin not ready" };
  }

  const capability = runtime.sources[args.source];
  const supported = capability?.actions.includes("musicLyric") ?? false;
  if (supported) {
    const musicInfo = await findMusicInfo(runtime, args.source, args.track);
    if (musicInfo) {
      const lyric = (await callOn(runtime, "musicLyric", musicInfo)) as MusicLyricRes | undefined;
      if (lyric?.lyric) return { ok: true, data: lyric };
    }
  }

  const fallback = await matchOnlineLyric(args.track);
  if (!fallback) return { ok: false, error: "no matching music info" };
  return { ok: true, data: fallback };
};

/**
 * 匹配插件封面
 * @param args - 匹配参数
 * @param runtime - 插件运行时
 * @returns 匹配结果
 */
export const matchPluginCover = async (
  args: PluginMatchCoverArgs,
  runtime: PluginRuntime,
): Promise<{ ok: boolean; data?: MusicPicRes; error?: string }> => {
  if (runtime.status.state !== "ready") {
    return { ok: false, error: "plugin not ready" };
  }

  const musicInfo = await findMusicInfo(runtime, args.source, args.track);
  if (!musicInfo) return { ok: false, error: "no matching music info" };

  const pic = (await callOn(runtime, "musicPic", musicInfo)) as MusicPicRes | undefined;
  if (!pic?.url) return { ok: false, error: "no cover returned" };
  return { ok: true, data: pic };
};
