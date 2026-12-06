/**
 * 歌词匹配的本地存储
 *
 * 手动选择永不过期；模糊匹配的成功记录 30 天后失效，并在条目数超限时按时间淘汰。
 * 只用 localStorage，不新增数据库表
 */

import type { LyricManualMatch, LyricMatchSource } from "@shared/types/lyrics";
import type { Track } from "@shared/types/player";
import { readJsonStorage, writeJsonStorage } from "../core/local-storage";
import { normalize, normalizeTrackArtists } from "./match";

/** 手动选择存储键 */
const MANUAL_KEY = "splayer.lyric.manualMatch";

/** 模糊匹配记录存储键 */
const MATCH_KEY = "splayer.lyric.matchCache";

/** 模糊匹配记录的有效期 */
const MATCH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** 模糊匹配记录的条目上限，超出后淘汰最早写入的 */
const MATCH_LIMIT = 500;

/** 一条模糊匹配记录 */
interface MatchEntry {
  /** 平台歌曲 id */
  id: string;
  /** 写入时间，毫秒 */
  at: number;
}

/** 模糊匹配记录表，键为 `${platform}|${identity}` */
type MatchTable = Record<string, MatchEntry>;

/**
 * 计算歌曲身份
 *
 * 时长按 5 秒粒度取整，避免同一首歌不同来源的毫秒差异导致命中失败
 * @param track - 歌曲信息
 * @returns 身份串
 */
export const buildTrackIdentity = (track: Track): string =>
  [
    normalize(track.title),
    normalizeTrackArtists(track).join(""),
    Math.round((track.duration ?? 0) / 5000),
  ].join("|");

/**
 * 读取模糊匹配记录表
 * @returns 记录表，无记录时为空对象
 */
const readMatchTable = (): MatchTable => readJsonStorage<MatchTable>(MATCH_KEY) ?? {};

/**
 * 淘汰过期与超限的记录
 * @param table - 记录表
 * @returns 清理后的记录表
 */
const pruneMatchTable = (table: MatchTable): MatchTable => {
  const now = Date.now();
  const entries = Object.entries(table).filter(([, entry]) => now - entry.at <= MATCH_TTL_MS);
  entries.sort((left, right) => left[1].at - right[1].at);
  const kept = entries.slice(Math.max(0, entries.length - MATCH_LIMIT));
  return Object.fromEntries(kept);
};

/**
 * 读取某平台已记录的匹配
 * @param track - 歌曲信息
 * @param platform - 歌词来源
 * @returns 平台歌曲 id，没有记录时为 null
 */
export const getMatchId = (track: Track, platform: LyricMatchSource): string | null => {
  const entry = readMatchTable()[`${platform}|${buildTrackIdentity(track)}`];
  if (!entry || Date.now() - entry.at > MATCH_TTL_MS) return null;
  return entry.id;
};

/**
 * 记录验证通过的匹配
 * @param track - 歌曲信息
 * @param platform - 歌词来源
 * @param id - 平台歌曲 id
 */
export const setMatchId = (track: Track, platform: LyricMatchSource, id: string): void => {
  const table = pruneMatchTable(readMatchTable());
  table[`${platform}|${buildTrackIdentity(track)}`] = { id, at: Date.now() };
  writeJsonStorage(MATCH_KEY, pruneMatchTable(table));
};

/**
 * 清除某平台的匹配记录
 * @param track - 歌曲信息
 * @param platform - 歌词来源
 */
export const forgetMatchId = (track: Track, platform: LyricMatchSource): void => {
  const table = readMatchTable();
  delete table[`${platform}|${buildTrackIdentity(track)}`];
  writeJsonStorage(MATCH_KEY, table);
};

/**
 * 读取手动选择
 * @param track - 歌曲信息
 * @returns 手动选择，没有时为 null
 */
export const getManualMatch = (track: Track): LyricManualMatch | null => {
  const table = readJsonStorage<Record<string, LyricManualMatch>>(MANUAL_KEY);
  return table?.[buildTrackIdentity(track)] ?? null;
};

/**
 * 保存手动选择
 * @param track - 歌曲信息
 * @param match - 用户选中的歌词
 */
export const setManualMatch = (track: Track, match: LyricManualMatch): void => {
  const table = readJsonStorage<Record<string, LyricManualMatch>>(MANUAL_KEY) ?? {};
  table[buildTrackIdentity(track)] = match;
  writeJsonStorage(MANUAL_KEY, table);
};

/**
 * 清除手动选择
 * @param track - 歌曲信息
 */
export const clearManualMatch = (track: Track): void => {
  const table = readJsonStorage<Record<string, LyricManualMatch>>(MANUAL_KEY);
  if (!table) return;
  delete table[buildTrackIdentity(track)];
  writeJsonStorage(MANUAL_KEY, table);
};
