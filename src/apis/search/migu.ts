import type { MgRawSong } from "@shared/types/platform/migu";
import type { Track } from "@shared/types/player";
import type { CoverItem } from "@/types/artist";
import { migu as mgApi } from "@/apis/migu";
import { mgSongsToTracks } from "@/utils/format/migu";
import type { SearchResult } from "./index";

const result = <T>(items: T[], total: number, offset: number): SearchResult<T> => ({
  items,
  total,
  hasMore: offset + items.length < total,
});

/**
 * 空结果
 * 参考实现的咪咕搜索开关里关掉了专辑/歌手/歌单，只保留歌曲，
 * 这里返回空页而不是抛错，避免整个搜索页显示错误
 * @returns 空搜索结果
 */
const empty = <T>(): SearchResult<T> => ({ items: [], total: 0, hasMore: false });

/**
 * 搜索咪咕单曲
 * @param keyword - 关键词
 * @param offset - 已加载条数
 * @param limit - 每页条数
 * @returns 单曲搜索结果
 */
export const songs = async (
  keyword: string,
  offset: number,
  limit: number,
): Promise<SearchResult<Track>> => {
  const body = await mgApi.search<{ total?: number; songs?: MgRawSong[] }>({
    keywords: keyword,
    page: Math.floor(offset / limit) + 1,
    limit,
  });
  const items = mgSongsToTracks(body.songs);
  return result(items, body.total ?? items.length, offset);
};

/**
 * 搜索咪咕专辑，暂未实现
 * @param _keyword - 关键词
 * @param _offset - 已加载条数
 * @param _limit - 每页条数
 * @returns 空结果
 */
export const albums = async (
  _keyword: string,
  _offset: number,
  _limit: number,
): Promise<SearchResult<CoverItem>> => empty<CoverItem>();

/**
 * 搜索咪咕歌手，暂未实现
 * @param _keyword - 关键词
 * @param _offset - 已加载条数
 * @param _limit - 每页条数
 * @returns 空结果
 */
export const artists = async (
  _keyword: string,
  _offset: number,
  _limit: number,
): Promise<SearchResult<CoverItem>> => empty<CoverItem>();

/**
 * 搜索咪咕歌单，暂未实现
 * @param _keyword - 关键词
 * @param _offset - 已加载条数
 * @param _limit - 每页条数
 * @returns 空结果
 */
export const playlists = async (
  _keyword: string,
  _offset: number,
  _limit: number,
): Promise<SearchResult<CoverItem>> => empty<CoverItem>();
