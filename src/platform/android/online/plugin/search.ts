/**
 * 插件搜索实现
 *
 * 渲染层的 search 接口映射到插件的 musicSearch 动作，再把插件候选回填成
 * QQ 音乐 / 酷狗歌曲结构，供 qqSongToTrack / kgSongToTrack 直接转换
 */

import type { KGSong, Quality } from "@shared/types/platform/kugou";
import type { QMSong } from "@shared/types/platform/qqmusic";
import { supportsSearch } from "@/utils/pluginCapability";
import { normalizeCoverUrl } from "./normalize";
import {
  PLUGIN_PLATFORM_LABEL,
  PLUGIN_SOURCE_KEYS,
  type PluginPlatform,
  type PluginSearchCandidate,
} from "./types";

/** 候选缓存上限，超出后按插入顺序淘汰，避免长期播放把搜索结果留在内存里 */
const CANDIDATE_CACHE_LIMIT = 512;

/** 已搜索过的候选，键为 `${platform}:${候选 id}` */
const candidateCache = new Map<string, PluginSearchCandidate>();

/**
 * 缓存本次搜索结果
 *
 * 取址时插件需要自己的音源 id 等自定义字段（extra），只靠渲染层回传的 id 取不到，
 * 因此候选 id 与渲染层实际回传的歌曲 id 都登记一份
 * @param platform - 在线平台
 * @param candidates - 本次命中的候选
 */
export const rememberCandidates = (
  platform: PluginPlatform,
  candidates: PluginSearchCandidate[],
): void => {
  for (const candidate of candidates) {
    const songId = candidateSongId(platform, candidate);
    for (const key of [candidate.id, songId]) {
      const cacheKey = `${platform}:${key}`;
      candidateCache.delete(cacheKey);
      candidateCache.set(cacheKey, candidate);
    }
  }
  while (candidateCache.size > CANDIDATE_CACHE_LIMIT) {
    const oldest = candidateCache.keys().next();
    if (oldest.done) break;
    candidateCache.delete(oldest.value);
  }
};

/**
 * 取回搜索阶段缓存的候选
 * @param platform - 在线平台
 * @param id - 渲染层回传的歌曲 id
 * @returns 命中的候选，未搜索过时为 undefined
 */
export const recallCandidate = (
  platform: PluginPlatform,
  id: string,
): PluginSearchCandidate | undefined => candidateCache.get(`${platform}:${id}`);

/**
 * 读取插件候选的扩展字段
 * @param candidate - 插件候选
 * @returns 扩展字段对象，字段不合法时为空对象
 */
const extraOf = (candidate: PluginSearchCandidate): Record<string, unknown> =>
  candidate.extra && typeof candidate.extra === "object" ? candidate.extra : {};

/**
 * 读取渲染层播放时会回传的歌曲 id
 *
 * QQ 用 mid、酷狗用 hash，插件往往把它们放在 extra 里而不是候选 id 上
 * @param platform - 在线平台
 * @param candidate - 插件候选
 * @returns 渲染层歌曲 id
 */
export const candidateSongId = (
  platform: PluginPlatform,
  candidate: PluginSearchCandidate,
): string => {
  const extra = extraOf(candidate);
  return platform === "qqmusic"
    ? String(extra.mid ?? extra.songmid ?? candidate.id)
    : String(extra.hash ?? candidate.id);
};

/**
 * 把插件候选转成 QQ 音乐歌曲结构
 * @param candidate - 插件候选
 * @returns 渲染层读取的 QMSong
 */
export const candidateToQmSong = (candidate: PluginSearchCandidate): QMSong => {
  const extra = extraOf(candidate);
  const mid = candidateSongId("qqmusic", candidate);
  return {
    id: mid,
    mid,
    mediaMid: typeof extra.mediaMid === "string" ? extra.mediaMid : mid,
    name: candidate.name,
    artist: candidate.singer ?? "",
    album: candidate.album ?? "",
    duration: Number(candidate.durationMs ?? 0),
    cover: normalizeCoverUrl(candidate.cover),
  };
};

/**
 * 把插件候选转成酷狗歌曲结构
 *
 * 渲染层播放酷狗歌曲时用 hash 当 id、albumAudioId 当 extId，
 * 这里必须让 hash 与 audioId 能回到插件才知道的音源标识上
 * @param candidate - 插件候选
 * @returns 渲染层读取的 KGSong
 */
export const candidateToKgSong = (candidate: PluginSearchCandidate): KGSong => {
  const extra = extraOf(candidate);
  const hash = candidateSongId("kugou", candidate);
  const audioId = Number(extra.audioId ?? 0);
  const albumAudioId = Number(extra.albumAudioId ?? 0);
  const duration = Number(candidate.durationMs ?? 0);
  const qualities: Quality[] = ["320k"];
  return {
    id: hash,
    hash,
    audioId: Number.isFinite(audioId) ? audioId : 0,
    ...(Number.isFinite(albumAudioId) && albumAudioId > 0 ? { albumAudioId } : {}),
    name: candidate.name,
    artist: candidate.singer ?? "",
    album: candidate.album ?? "",
    albumId: extra.albumId === undefined ? "" : String(extra.albumId),
    interval: Math.round(duration / 1000),
    duration,
    cover: normalizeCoverUrl(candidate.cover),
    qualities,
    hashes: { "320k": hash },
    sizes: {},
  };
};

/**
 * 组装插件搜索的响应体，字段与官方接口保持一致
 * @param platform - 在线平台
 * @param candidates - 本次命中的候选
 * @param total - 该关键词的总命中数
 * @returns 渲染层读取的响应体
 */
export const buildSearchBody = (
  platform: PluginPlatform,
  candidates: PluginSearchCandidate[],
  total: number,
): { total: number; songs: QMSong[] | KGSong[] } =>
  platform === "qqmusic"
    ? { total, songs: candidates.map(candidateToQmSong) }
    : { total, songs: candidates.map(candidateToKgSong) };

/**
 * 规整插件搜索候选
 * @param info - 插件返回的候选原始数据
 * @returns 合法候选，缺 id 或名称时为 null
 */
const toCandidate = (info: unknown): PluginSearchCandidate | null => {
  if (!info || typeof info !== "object") return null;
  const raw = info as Record<string, unknown>;
  const id = typeof raw.id === "string" ? raw.id : "";
  const name = typeof raw.name === "string" ? raw.name : "";
  if (!id || !name) return null;
  const duration = Number(raw.durationMs);
  return {
    id,
    name,
    ...(typeof raw.singer === "string" ? { singer: raw.singer } : {}),
    ...(typeof raw.album === "string" ? { album: raw.album } : {}),
    ...(Number.isFinite(duration) ? { durationMs: duration } : {}),
    ...(typeof raw.cover === "string" ? { cover: raw.cover } : {}),
    ...(raw.extra && typeof raw.extra === "object"
      ? { extra: raw.extra as Record<string, unknown> }
      : {}),
  };
};

/**
 * 在插件里按关键词搜索单曲
 * @param platform - 在线平台
 * @param params - 渲染层传入的 search 参数
 * @returns 搜索响应体；没有插件支持该平台的搜索时为 null
 */
export const searchPluginPlatform = async (
  platform: PluginPlatform,
  params: Record<string, unknown>,
): Promise<unknown | null> => {
  const keyword = String(params.keywords ?? params.keyword ?? "").trim();
  if (!keyword) return null;
  const page = Math.max(1, Math.floor(Number(params.page ?? 1)) || 1);
  const rawLimit = Math.floor(Number(params.limit ?? 30)) || 30;
  const limit = Math.min(50, Math.max(1, rawLimit));
  const label = PLUGIN_PLATFORM_LABEL[platform];
  try {
    const { listPlugins, searchByPlugin } = await import("../../plugin-host/registry");
    for (const plugin of listPlugins()) {
      if (!plugin.enabled || plugin.status.state !== "ready") continue;
      const pluginId: string = plugin.manifest.id;
      for (const source of PLUGIN_SOURCE_KEYS[platform]) {
        const capability = plugin.status.sources[source];
        if (!supportsSearch(capability)) continue;
        try {
          const result = await searchByPlugin({ pluginId, source, keyword, page, limit });
          const candidates = result.items
            .map((track) => toCandidate(track.plugin?.musicInfo))
            .filter((item): item is PluginSearchCandidate => item !== null);
          if (candidates.length === 0) continue;
          rememberCandidates(platform, candidates);
          return buildSearchBody(platform, candidates, result.total);
        } catch (error) {
          console.warn(`[plugin-platform] ${label} 插件 ${pluginId}/${source} 搜索失败`, error);
        }
      }
    }
    return null;
  } catch (error) {
    console.warn(`[plugin-platform] ${label} 搜索失败`, error);
    return null;
  }
};
