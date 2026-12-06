import type { LibraryStats, StatsApi } from "@shared/types/stats";
import { allTracksLite } from "../adapters/libraryIndex";
import { aggregateLibraryStats } from "../adapters/libraryStats";
import {
  getPlayHistoryDaily,
  getPlayHistoryHourly,
  getRecentTracks,
  getStatsSummary,
  getTopAlbums,
  getTopArtists,
  getTopTracks,
  recordFavorite,
  recordPlay,
  setLivePlay,
} from "./stats-store";

/**
 * 同步进行中的播放会话
 *
 * 会话在切歌或退出时才落库，读取前补上正在播的这一首；播放器统计模块会拉起 stores，按需装载避免平台 API 创建时就触达播放器
 */
const syncLivePlay = async (): Promise<void> => {
  const { peekLivePlay } = await import("@/core/player/stats");
  setLivePlay(peekLivePlay());
};

/**
 * 取曲库规模指标
 * @returns 由本地曲库索引聚合出的曲库统计
 */
const readLibraryStats = async (): Promise<LibraryStats> =>
  aggregateLibraryStats(await allTracksLite());

/**
 * 创建播放统计分组实现
 *
 * 播放与收藏记录落盘在应用数据目录的 `stats.json`，曲库规模指标取自本地曲库索引
 * @returns 统计 API
 */
export const createStatsApi = (): StatsApi => ({
  recordPlay: (event) => recordPlay(event),
  recordFavorite: (event) => recordFavorite(event),
  getStatsSummary: async () => {
    await syncLivePlay();
    return getStatsSummary();
  },
  getTopTracks: async (limit) => {
    await syncLivePlay();
    return getTopTracks(limit);
  },
  getRecentTracks: async (limit) => {
    await syncLivePlay();
    return getRecentTracks(limit);
  },
  getLibraryStats: () => readLibraryStats(),
  getPlayHistoryDaily: async (days) => {
    await syncLivePlay();
    return getPlayHistoryDaily(days);
  },
  getPlayHistoryHourly: async () => {
    await syncLivePlay();
    return getPlayHistoryHourly();
  },
  getTopAlbums: async (limit) => {
    await syncLivePlay();
    return getTopAlbums(limit);
  },
  getTopArtists: async (limit) => {
    await syncLivePlay();
    return getTopArtists(limit);
  },
});
