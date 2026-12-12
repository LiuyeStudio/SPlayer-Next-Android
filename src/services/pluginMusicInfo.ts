/**
 * 插件取址用的 musicInfo 构造
 *
 * LX 音源脚本按各音源自己的命名读取歌曲标识：网易云认 `songmid`、QQ 认
 * `songmid + strMediaMid`、酷狗认 `hash + albumAudioId`、酷我认 `rid + musicrid`，
 * 且大部分脚本会先校验标识再取址。宿主只传 id/songmid/songId 会让脚本直接报
 * 「没ID」「要歌名」，因此这里统一按 LX 桌面端搜索结果的实际字段集组装
 */

import type { Track } from "@shared/types/player";
import type { MusicSearchCandidate, PluginQuality } from "@shared/types/plugin";
import { kwMusicRidOf, kwRidOf } from "@shared/utils/platformIds";

/** LX 音源脚本使用的音质串，按码率由低到高排列 */
export const LX_QUALITY_ORDER = ["128k", "192k", "320k", "flac", "flac24bit"] as const;

/** LX 音质串 */
export type LxQuality = (typeof LX_QUALITY_ORDER)[number];

/** 宿主音质等级 → 请求的 LX 音质串 */
const HOST_TO_LX_QUALITY: Record<PluginQuality, LxQuality> = {
  lq: "128k",
  sq: "192k",
  hq: "320k",
  lossless: "flac",
  "hi-res": "flac24bit",
};

/** 音质未指明时按 lx 默认的 320k 请求 */
const DEFAULT_LX_QUALITY: LxQuality = "320k";

/** 组装完成的 lx 形状歌曲信息，字段随音源不同而不同 */
export type PluginMusicInfo = Record<string, unknown> & { songmid: string };

/**
 * 取音质串在顺序表里的序号
 * @param quality - 音质串
 * @returns 序号，未知音质返回 -1
 */
const rankOfQuality = (quality: string): number => LX_QUALITY_ORDER.indexOf(quality as LxQuality);

/**
 * 把宿主音质档位折算成脚本实际支持的音质串
 *
 * 脚本在 `inited` 里声明的 `qualitys` 很少包含 192k，直接透传会得到「不支持音质」，
 * 所以按白名单就近降级：优先取不高于请求档位的最高音质，全都不高于时取最低音质
 * @param quality - 宿主音质等级
 * @param declared - 脚本声明的音质串白名单
 * @returns 脚本可处理的音质串
 */
export const resolveLxQuality = (
  quality: PluginQuality | undefined,
  declared: readonly string[] = [],
): string => {
  const requested = HOST_TO_LX_QUALITY[quality ?? "hq"] ?? DEFAULT_LX_QUALITY;
  const known = declared.filter((item) => rankOfQuality(item) >= 0);
  if (known.length === 0 || known.includes(requested)) return requested;
  const requestedRank = rankOfQuality(requested);
  const lower = known
    .filter((item) => rankOfQuality(item) <= requestedRank)
    .sort((a, b) => rankOfQuality(b) - rankOfQuality(a));
  if (lower.length > 0) return lower[0];
  return known.sort((a, b) => rankOfQuality(a) - rankOfQuality(b))[0];
};

/**
 * 把字段统一成去空白后的字符串
 * @param value - 任意字段值
 * @returns 字符串，非字符串/非有限数字时为空串
 */
const textOf = (value: unknown): string => {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
};

/**
 * 按优先级取第一个非空字段
 * @param candidates - 候选值
 * @returns 第一个非空字符串，全部为空时返回空串
 */
const firstOf = (...candidates: unknown[]): string => {
  for (const candidate of candidates) {
    const value = textOf(candidate);
    if (value) return value;
  }
  return "";
};

/**
 * 把时长换算成 lx 的 `mm:ss` 文案
 * @param durationMs - 时长（毫秒）
 * @returns `mm:ss` 文案，时长无效时为 null
 */
const intervalOf = (durationMs: number): string | null => {
  if (!(durationMs > 0)) return null;
  const totalSec = Math.round(durationMs / 1000);
  return `${Math.floor(totalSec / 60)
    .toString()
    .padStart(2, "0")}:${(totalSec % 60).toString().padStart(2, "0")}`;
};

/**
 * 判断字符串是否为酷狗那种 32 位 hash
 * @param value - 待判断的字符串
 * @returns 是否为 32 位十六进制串
 */
const isKugouHash = (value: string): boolean => /^[0-9a-fA-F]{32}$/.test(value);

/** 宿主拼出的插件曲目 id 前缀，形如 `plugin:插件:音源:歌曲` */
const PLUGIN_TRACK_PREFIX = "plugin:";

/**
 * 还原插件曲目 id 里的源内歌曲 id
 *
 * 插件搜索返回的曲目 id 会被宿主拼成 `plugin:插件:音源:歌曲` 以保持全局唯一，
 * 但脚本要的是最后那段源内 id，其余部分只对宿主有意义
 * @param value - 宿主曲目 id 或源内 id
 * @returns 源内 id，没有前缀时原样返回
 */
export const unwrapPluginTrackId = (value: string): string => {
  if (!value.startsWith(PLUGIN_TRACK_PREFIX)) return value;
  const segments = value.split(":");
  // 段的顺序是 plugin / 插件 id / 音源 key / 源内歌曲 id，末段才是脚本要的
  if (segments.length < 4) return value;
  try {
    return decodeURIComponent(segments.slice(3).join(":")) || value;
  } catch {
    return value;
  }
};

/**
 * 展开插件搜索候选携带的原始字段
 *
 * lx 垫片把脚本返回的整条歌曲信息塞在 `extra` 里，取址时这些字段（rid / copyrightId /
 * albumAudioId 等）必须回到顶层，脚本才读得到
 * @param origin - 插件搜索命中的候选
 * @returns 合并后的原始字段
 */
export const flattenPluginOrigin = (
  origin: MusicSearchCandidate | undefined,
): Record<string, unknown> => {
  if (!origin) return {};
  // 老版本候选把原始字段包在 extra 里，展开后不能把这个壳继续往下传
  const { extra, ...rest } = origin as MusicSearchCandidate & {
    extra?: Record<string, unknown>;
  };
  const nested = extra && typeof extra === "object" ? extra : {};
  return { ...nested, ...rest };
};

/**
 * 构造插件取址用的 musicInfo
 *
 * 输出字段与 LX 桌面端 `musicSearch` 返回的歌曲信息对齐：基础字段之外按音源补
 * `strMediaMid` / `mediaMid` / `hash` / `albumAudioId` / `copyrightId` / `rid` 等，
 * 并补齐脚本会用到的 `types` / `_types` / `typeUrl` / `meta`
 * @param track - 待播放曲目
 * @param pluginSource - 插件音源 key（wy / tx / kg / kw / mg）
 * @param quality - 请求的宿主音质等级
 * @param origin - 插件搜索命中的候选原始信息，插件音源直接播放时传入
 * @returns lx 脚本可读的 musicInfo
 */
export const buildPluginMusicInfo = (
  track: Track,
  pluginSource: string,
  quality: PluginQuality = "hq",
  origin?: MusicSearchCandidate,
): PluginMusicInfo => {
  const seed = flattenPluginOrigin(origin);
  const seedMeta =
    seed.meta && typeof seed.meta === "object" ? (seed.meta as Record<string, unknown>) : {};
  const lxQuality = resolveLxQuality(quality);
  const id = firstOf(unwrapPluginTrackId(track.id), seed.id, seed.songmid);
  const albumId = firstOf(seed.albumId, seedMeta.albumId, track.album?.id);
  const albumName = firstOf(seed.albumName, seedMeta.albumName, track.album?.name);
  const interval = intervalOf(track.duration);
  const img = track.cover ?? (firstOf(seed.img, seedMeta.picUrl) || null);
  const singer =
    firstOf(seed.singer, seed.artist) ||
    track.artists
      .map((artist) => artist.name)
      .filter(Boolean)
      .join("/");

  const hash = firstOf(seed.hash, seedMeta.hash, isKugouHash(id) ? id : "");
  const isQQ = pluginSource === "tx" || pluginSource === "qqmusic";
  const isKugou = pluginSource === "kg" || pluginSource === "kugou";
  const isKuwo = pluginSource === "kw" || pluginSource === "kuwo";
  const isMigu = pluginSource === "mg" || pluginSource === "migu";
  const strMediaMid = firstOf(
    seed.strMediaMid,
    seed.mediaMid,
    seedMeta.strMediaMid,
    isQQ ? track.mediaId : "",
    isQQ ? id : "",
  );
  const albumMid = firstOf(seed.albumMid, seedMeta.albumMid, isQQ ? albumId : "");
  const albumAudioId = firstOf(seed.albumAudioId, seed.album_audio_id, isKugou ? track.extId : "");
  // 咪咕脚本认 copyrightId，宿主搜索结果把它存在 extId 上
  const copyrightId = firstOf(
    seed.copyrightId,
    seed.copyright_id,
    seed.contentId,
    isMigu ? track.extId : "",
  );
  // 酷我脚本认 rid 与 musicrid，官方搜索结果只有 id 可用，在这里补前缀
  const rid = firstOf(seed.rid, seed.musicrid, seed.songId, isKuwo ? kwRidOf(id) : "");
  const musicrid = firstOf(
    seed.musicrid,
    seed.rid ? `MUSIC_${seed.rid}` : "",
    isKuwo ? kwMusicRidOf(rid) : "",
  );
  const songId = firstOf(seed.songId, seedMeta.songId, track.extId, id);

  const meta: Record<string, unknown> = {
    ...seedMeta,
    songId,
    albumId,
    albumName,
    picUrl: img,
  };
  const identifiers: Record<string, string> = {
    songmid: firstOf(seed.songmid, isKugou ? hash : "", id),
    songId,
    hash,
    strMediaMid,
    mediaMid: strMediaMid,
    mid: firstOf(seed.mid, isQQ ? id : ""),
    albumMid,
    albumAudioId,
    copyrightId,
    rid,
    musicrid,
  };
  for (const [key, value] of Object.entries(identifiers)) {
    if (value) meta[key] = value;
  }

  const streamKey = hash || strMediaMid || musicrid;
  const musicInfo: PluginMusicInfo = {
    ...seed,
    id: firstOf(seed.id, identifiers.songmid, id),
    songmid: identifiers.songmid,
    songId,
    name: firstOf(seed.name, seed.title, track.title),
    singer,
    source: pluginSource,
    interval,
    img,
    lrc: seed.lrc ?? null,
    otherSource: seed.otherSource ?? null,
    albumId,
    albumName,
    types: [lxQuality],
    _types: streamKey
      ? { [lxQuality]: { size: Number(track.fileSize ?? 0) || 0, hash: streamKey } }
      : {},
    typeUrl: {},
    meta,
  };
  for (const [key, value] of Object.entries(identifiers)) {
    if (value) musicInfo[key] = value;
  }
  return musicInfo;
};
