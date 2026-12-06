import type { LibraryStats, StatsApi } from "@shared/types/stats";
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
} from "./stats-store";

/** 空曲库统计，曲库索引由本地曲库分区维护，这里只保证契约形状 */
const EMPTY_LIBRARY_STATS: LibraryStats = {
  trackCount: 0,
  albumCount: 0,
  artistCount: 0,
  totalDurationMs: 0,
  totalFileSize: 0,
  codecs: [],
};

/**
 * 创建播放统计分组实现
 *
 * 记录落盘在应用数据目录的 `stats.json`，曲库规模类指标由曲库分区提供
 * @returns 统计 API
 */
export const createStatsApi = (): StatsApi => ({
  recordPlay: (event) => recordPlay(event),
  recordFavorite: (event) => recordFavorite(event),
  getStatsSummary: () => getStatsSummary(),
  getTopTracks: (limit) => getTopTracks(limit),
  getRecentTracks: (limit) => getRecentTracks(limit),
  getLibraryStats: async () => ({ ...EMPTY_LIBRARY_STATS, codecs: [] }),
  getPlayHistoryDaily: (days) => getPlayHistoryDaily(days),
  getPlayHistoryHourly: () => getPlayHistoryHourly(),
  getTopAlbums: (limit) => getTopAlbums(limit),
  getTopArtists: (limit) => getTopArtists(limit),
});
