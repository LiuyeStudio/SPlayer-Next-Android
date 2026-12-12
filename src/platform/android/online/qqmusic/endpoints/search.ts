/**
 * QQ 音乐四分类搜索
 *
 * 走概念版（qqmusiclight）的 DoSearchForQQMusicLite，按 type 分派到
 * 单曲、专辑、歌手、歌单四类响应字段
 */

import type { QMAlbumItem, QMArtistItem, QMPlaylistItem } from "@shared/types/platform/qqmusic";
import { formatSingerName, secureUrl, stripHighlight } from "../config";
import type { PlatformModule } from "../../http";
import { qmRequest } from "../request";
import { normalizeQMSong, type QMAudioInfo } from "../song";

/** 搜索响应 */
interface MobileSearchResponse {
  body?: {
    item_song?: QMAudioInfo[];
    item_album?: MobileAlbum[];
    singer?: MobileArtist[];
    item_songlist?: MobilePlaylist[];
  };
  meta?: { sum?: number };
}

/** 专辑搜索结果项 */
interface MobileAlbum {
  id?: number;
  albummid?: string;
  name?: string;
  pic?: string;
  singer?: string;
  singer_list?: Array<{ mid?: string; name?: string }>;
  song_num?: number;
}

/** 歌手搜索结果项 */
interface MobileArtist {
  singerID?: number;
  singerMID?: string;
  singerName?: string;
  singerPic?: string;
  iconurl?: string;
  albumNum?: number;
  songNum?: number;
}

/** 歌单搜索结果项 */
interface MobilePlaylist {
  dissid?: string;
  dissname?: string;
  logo?: string;
  layer_url?: string;
  songnum?: number;
  listennum?: number;
  nickname?: string;
}

/**
 * 生成移动端搜索所需的会话 ID
 * @returns 由随机分组、随机数与当日毫秒偏移拼成的大整数串
 */
const createSearchId = (): string => {
  const group = BigInt(Math.floor(Math.random() * 20) + 1);
  const random = BigInt(Math.floor(Math.random() * 4194305));
  const todayMs = BigInt(Date.now() % 86400000);
  return String(group * 18014398509481984n + random * 4294967296n + todayMs);
};

/**
 * 发起一次搜索请求
 * @param keywords - 搜索关键词
 * @param page - 从 1 开始的页码
 * @param limit - 每页条数
 * @param searchType - 上游分类编号
 * @returns 未归一的搜索响应
 */
const searchMobile = (
  keywords: string,
  page: number,
  limit: number,
  searchType: number,
): Promise<MobileSearchResponse> =>
  qmRequest<MobileSearchResponse>(
    "music.search.SearchCgiService",
    "DoSearchForQQMusicLite",
    {
      search_id: createSearchId(),
      remoteplace: "search.android.keyboard",
      query: keywords,
      page_num: page,
      num_per_page: limit,
      search_type: searchType,
      highlight: 0,
      nqc_flag: 0,
      page_id: 1,
      grp: 1,
    },
    {
      signed: true,
      comm: { tmeAppID: "qqmusiclight", cv: "1003006", v: "1003006" },
    },
  );

/**
 * 搜索单曲
 * @param keywords - 搜索关键词
 * @param page - 页码
 * @param limit - 每页条数
 * @returns 归一化歌曲列表与总数
 */
const searchSongs = async (keywords: string, page: number, limit: number) => {
  const data = await searchMobile(keywords, page, limit, 0);
  const songs = (data.body?.item_song ?? []).map((song) => normalizeQMSong(song));
  return { total: data.meta?.sum ?? songs.length, songs };
};

/**
 * 搜索专辑
 * @param keywords - 搜索关键词
 * @param page - 页码
 * @param limit - 每页条数
 * @returns 专辑列表与总数
 */
const searchAlbums = async (keywords: string, page: number, limit: number) => {
  const data = await searchMobile(keywords, page, limit, 2);
  const albums: QMAlbumItem[] = (data.body?.item_album ?? []).map((album) => ({
    id: album.albummid ?? String(album.id ?? ""),
    name: album.name ?? "",
    cover: secureUrl(album.pic),
    artist: album.singer || formatSingerName(album.singer_list),
    artistMid: album.singer_list?.[0]?.mid ?? "",
    trackCount: album.song_num ?? 0,
  }));
  return { total: data.meta?.sum ?? albums.length, albums };
};

/**
 * 搜索歌手
 * @param keywords - 搜索关键词
 * @param page - 页码
 * @param limit - 每页条数
 * @returns 歌手列表与总数
 */
const searchArtists = async (keywords: string, page: number, limit: number) => {
  const data = await searchMobile(keywords, page, limit, 1);
  const artists: QMArtistItem[] = (data.body?.singer ?? []).map((artist) => ({
    id: artist.singerMID ?? String(artist.singerID ?? ""),
    name: artist.singerName ?? "",
    cover: secureUrl(artist.singerPic || artist.iconurl),
    albumCount: artist.albumNum ?? 0,
    songCount: artist.songNum ?? 0,
  }));
  return { total: data.meta?.sum ?? artists.length, artists };
};

/**
 * 搜索歌单
 * @param keywords - 搜索关键词
 * @param page - 页码
 * @param limit - 每页条数
 * @returns 歌单列表与总数
 */
const searchPlaylists = async (keywords: string, page: number, limit: number) => {
  const data = await searchMobile(keywords, page, limit, 3);
  const playlists: QMPlaylistItem[] = (data.body?.item_songlist ?? []).map((playlist) => ({
    id: playlist.dissid ?? "",
    name: stripHighlight(playlist.dissname),
    cover: secureUrl(playlist.logo || playlist.layer_url),
    creator: playlist.nickname ?? "",
    trackCount: playlist.songnum ?? 0,
    playCount: playlist.listennum ?? 0,
  }));
  return { total: data.meta?.sum ?? playlists.length, playlists };
};

/**
 * 搜索入口
 * @param params - `{ keywords, type = 0, page = 1, limit = 30 }`，type 与主进程一致
 * @returns `{ total, songs | albums | artists | playlists }`
 */
export const qqSearch: PlatformModule = async (params) => {
  const {
    keywords = "",
    page = 1,
    limit = 30,
    type = 0,
  } = params as { keywords?: string; page?: number; limit?: number; type?: number };
  if (!keywords)
    return { status: 200, body: { code: 400, total: 0, message: "keywords required" } };
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.max(1, Number(limit) || 30);
  const query = String(keywords);
  const result =
    type === 0
      ? await searchSongs(query, pageNum, limitNum)
      : type === 8
        ? await searchAlbums(query, pageNum, limitNum)
        : type === 9
          ? await searchArtists(query, pageNum, limitNum)
          : type === 2
            ? await searchPlaylists(query, pageNum, limitNum)
            : null;
  if (!result) {
    return { status: 200, body: { code: 400, total: 0, message: `不支持的搜索类型：${type}` } };
  }
  return { status: 200, body: { code: 200, ...result } };
};
