import type { Artist, Track } from "@shared/types/player";
import type {
  DailyPlayStats,
  FavoriteEventInput,
  HourlyPlayStats,
  PlayEventInput,
  PlayStatsSummary,
  TopAlbum,
  TopArtist,
  TopTrack,
} from "@shared/types/stats";
import { readJsonFile, writeJsonFile } from "./json-file";
import { dataPath } from "./paths";

/** 统计文件相对数据根目录的路径 */
const STATS_FILE = "stats.json";
/** 落盘防抖毫秒，播放结束是低频事件，但仍合并连续写入 */
const SAVE_DEBOUNCE_MS = 1000;
/** 保留的播放记录条数上限，超出后丢弃最旧的记录 */
const PLAY_WINDOW = 2000;
/** 保留的收藏记录条数上限 */
const FAVORITE_WINDOW = 1000;

/** 单条播放记录 */
interface PlayRecord {
  /** 播放当时的曲目快照 */
  track: Track;
  /** 开始播放时间戳 */
  startedAt: number;
  /** 实际收听毫秒 */
  listenedMs: number;
}

/** 单条收藏变更记录 */
interface FavoriteRecord {
  /** 操作当时的曲目快照 */
  track: Track;
  /** 操作时间戳 */
  at: number;
  /** 操作类型 */
  action: "add" | "remove";
}

/** 落盘的统计结构 */
interface StatsFile {
  /** 结构版本号 */
  version: 1;
  /** 累计计数器，不受记录窗口淘汰影响 */
  totals: { playCount: number; listenedMs: number };
  /** 播放记录窗口 */
  plays: PlayRecord[];
  /** 收藏记录窗口 */
  favorites: FavoriteRecord[];
}

/** 内存中的统计状态，首次访问时装载 */
let state: StatsFile | null = null;
/** 装载中的 Promise，避免并发首读重复解析 */
let loading: Promise<StatsFile> | null = null;
/** 落盘防抖句柄 */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** 进行中的播放会话快照，只并入读取结果，不落盘 */
let livePlay: PlayRecord | null = null;

/**
 * 空统计结构
 * @returns 初始状态
 */
const emptyState = (): StatsFile => ({
  version: 1,
  totals: { playCount: 0, listenedMs: 0 },
  plays: [],
  favorites: [],
});

/**
 * 立即落盘
 */
const flush = (): void => {
  if (!state) return;
  const snapshot = state;
  void dataPath(STATS_FILE).then((path) => writeJsonFile(path, snapshot));
};

/**
 * 安排一次防抖落盘
 */
const scheduleSave = (): void => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, SAVE_DEBOUNCE_MS);
};

/**
 * 装载统计文件
 * @returns 统计状态
 */
const load = async (): Promise<StatsFile> => {
  if (state) return state;
  if (!loading) {
    loading = dataPath(STATS_FILE)
      .then((path) => readJsonFile<StatsFile>(path))
      .then((stored) => stored ?? emptyState());
  }
  state = await loading;
  return state;
};

// 页面被系统回收前尽量把未落盘的记录写出去
window.addEventListener("pagehide", () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  flush();
});

/**
 * 更新进行中的播放会话
 *
 * 播放会话要等结算才写入统计，进行中的一首借这份快照出现在读取结果里，因此刚播的歌不会显示为 0
 * @param record - 会话快照，null 表示当前没有进行中的播放
 */
export const setLivePlay = (record: PlayEventInput | null): void => {
  livePlay = record
    ? { track: record.track, startedAt: record.startedAt, listenedMs: record.listenedMs }
    : null;
};

/**
 * 取参与聚合的播放记录，含进行中的会话
 * @param current - 已装载的统计状态
 * @returns 已落盘记录加上进行中的会话
 */
const playsOf = (current: StatsFile): PlayRecord[] =>
  livePlay ? [...current.plays, livePlay] : current.plays;

/**
 * 生成曲目聚合键
 * @param track - 曲目
 * @returns 曲目唯一键
 */
const trackKey = (track: Track): string => `${track.source}:${track.serverId ?? ""}:${track.id}`;

/**
 * 取本地时区某天零点
 * @param ms - 任意时间戳
 * @returns 当天零点的毫秒值
 */
const startOfDay = (ms: number): number => {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/**
 * 取本地时区本周一零点
 * @param ms - 任意时间戳
 * @returns 本周一零点的毫秒值
 */
const startOfWeek = (ms: number): number => {
  const date = new Date(startOfDay(ms));
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return date.getTime();
};

/**
 * 生成 YYYY-MM-DD 本地日期键
 * @param ms - 任意时间戳
 * @returns 日期键
 */
const dayKey = (ms: number): string => {
  const date = new Date(ms);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

/**
 * 按曲目聚合播放次数
 * @param plays - 播放记录
 * @returns 键到曲目、次数与最后播放时间的映射
 */
const groupByTrack = (
  plays: PlayRecord[],
): Map<string, { track: Track; count: number; at: number }> => {
  const groups = new Map<string, { track: Track; count: number; at: number }>();
  for (const play of plays) {
    const key = trackKey(play.track);
    const current = groups.get(key);
    if (current) {
      current.count += 1;
      current.at = Math.max(current.at, play.startedAt);
    } else {
      groups.set(key, { track: play.track, count: 1, at: play.startedAt });
    }
  }
  return groups;
};

/**
 * 分组合并函数，按名称归并并保留代表曲目
 * @param entries - 聚合后的曲目条目
 * @param nameOf - 从曲目取分组名称，返回 null 表示不参与分组
 * @returns 名称到次数与代表曲目的映射
 */
const groupByName = (
  entries: { track: Track; count: number }[],
  nameOf: (track: Track) => string | null,
): Map<string, { track: Track; count: number }> => {
  const groups = new Map<string, { track: Track; count: number }>();
  for (const entry of entries) {
    const name = nameOf(entry.track);
    if (!name) continue;
    const current = groups.get(name);
    if (current) current.count += entry.count;
    else groups.set(name, { track: entry.track, count: entry.count });
  }
  return groups;
};

/**
 * 记录一次播放
 * @param event - 播放事件
 */
export const recordPlay = (event: PlayEventInput): void => {
  void load().then((current) => {
    current.totals.playCount += 1;
    current.totals.listenedMs += event.listenedMs;
    current.plays.push({
      track: event.track,
      startedAt: event.startedAt,
      listenedMs: event.listenedMs,
    });
    if (current.plays.length > PLAY_WINDOW)
      current.plays.splice(0, current.plays.length - PLAY_WINDOW);
    scheduleSave();
  });
};

/**
 * 记录一次收藏变更
 * @param event - 收藏事件
 */
export const recordFavorite = (event: FavoriteEventInput): void => {
  void load().then((current) => {
    current.favorites.push({ track: event.track, at: Date.now(), action: event.action });
    if (current.favorites.length > FAVORITE_WINDOW) {
      current.favorites.splice(0, current.favorites.length - FAVORITE_WINDOW);
    }
    scheduleSave();
  });
};

/**
 * 取播放统计汇总
 * @returns 汇总数据
 */
export const getStatsSummary = async (): Promise<PlayStatsSummary> => {
  const current = await load();
  const plays = playsOf(current);
  const now = Date.now();
  const todayStart = startOfDay(now);
  const weekStart = startOfWeek(now);
  const lastWeekStart = startOfWeek(weekStart - 1);
  let todayListenedMs = 0;
  let weekListenedMs = 0;
  let lastWeekListenedMs = 0;
  let weekPlayCount = 0;
  const days = new Set<string>();
  for (const play of plays) {
    days.add(dayKey(play.startedAt));
    if (play.startedAt >= todayStart) todayListenedMs += play.listenedMs;
    if (play.startedAt >= weekStart) {
      weekListenedMs += play.listenedMs;
      weekPlayCount += 1;
    } else if (play.startedAt >= lastWeekStart) {
      lastWeekListenedMs += play.listenedMs;
    }
  }
  let streakDays = 0;
  const cursor = new Date(todayStart);
  while (days.has(dayKey(cursor.getTime()))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  const weekFavoriteAdds = current.favorites.filter(
    (favorite) => favorite.action === "add" && favorite.at >= weekStart,
  ).length;
  return {
    todayListenedMs,
    weekListenedMs,
    lastWeekListenedMs,
    totalListenedMs: current.totals.listenedMs + (livePlay?.listenedMs ?? 0),
    weekPlayCount,
    totalPlayCount: current.totals.playCount + (livePlay ? 1 : 0),
    weekFavoriteAdds,
    streakDays,
  };
};

/**
 * 取最常播放的曲目
 * @param limit - 条数上限
 * @returns 按次数倒序的曲目
 */
export const getTopTracks = async (limit: number): Promise<TopTrack[]> => {
  const current = await load();
  return [...groupByTrack(playsOf(current)).values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((entry) => ({ track: entry.track, playCount: entry.count }));
};

/**
 * 取最近播放的曲目
 * @param limit - 条数上限
 * @returns 按最后播放时间倒序去重的曲目
 */
export const getRecentTracks = async (limit: number): Promise<Track[]> => {
  const current = await load();
  return [...groupByTrack(playsOf(current)).values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((entry) => entry.track);
};

/**
 * 取最近若干天的每日播放次数
 * @param days - 天数，含今天
 * @returns 按日期升序的统计
 */
export const getPlayHistoryDaily = async (days: number): Promise<DailyPlayStats[]> => {
  const current = await load();
  const counts = new Map<string, number>();
  for (const play of playsOf(current)) {
    const key = dayKey(play.startedAt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const result: DailyPlayStats[] = [];
  const cursor = new Date(startOfDay(Date.now()));
  cursor.setDate(cursor.getDate() - Math.max(0, days - 1));
  for (let i = 0; i < days; i++) {
    const key = dayKey(cursor.getTime());
    result.push({ day: key, playCount: counts.get(key) ?? 0 });
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
};

/**
 * 取各小时的累计播放次数
 * @returns 24 条按小时排列的统计
 */
export const getPlayHistoryHourly = async (): Promise<HourlyPlayStats[]> => {
  const current = await load();
  const counts = new Array<number>(24).fill(0);
  for (const play of playsOf(current)) {
    const hour = new Date(play.startedAt).getHours();
    counts[hour] += 1;
  }
  return counts.map((playCount, hour) => ({ hour, playCount }));
};

/**
 * 取最常播放的专辑
 * @param limit - 条数上限
 * @returns 按次数倒序的专辑
 */
export const getTopAlbums = async (limit: number): Promise<TopAlbum[]> => {
  const current = await load();
  const entries = [...groupByTrack(playsOf(current)).values()];
  return [...groupByName(entries, (track) => track.album?.name ?? null).values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((entry) => ({ track: entry.track, playCount: entry.count }));
};

/**
 * 取最常播放的歌手
 * @param limit - 条数上限
 * @returns 按次数倒序的歌手
 */
export const getTopArtists = async (limit: number): Promise<TopArtist[]> => {
  const current = await load();
  const entries = [...groupByTrack(playsOf(current)).values()];
  return [...groupByName(entries, (track) => track.artists[0]?.name ?? null).values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((entry) => {
      const artist: Artist = entry.track.artists[0] ?? { name: "未知歌手" };
      return { artist, track: entry.track, playCount: entry.count };
    });
};
