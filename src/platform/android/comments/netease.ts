/**
 * Android 网易云评论
 *
 * 走渲染层已有的 eapi 通道，策略与桌面端 services/comments 一致：曲目本身来自网易云时
 * 直接用它的 id，其余来源（QQ / 酷狗 / 本地 / 流媒体 / 插件）按歌名与歌手搜索一次再匹配，
 * 匹配不到就如实报错，不让面板空转
 */

import type { MusicCommentPage } from "@shared/types/comment";
import type { Track } from "@shared/types/player";
import i18n from "@/i18n";
import { buildLyricSearchKeyword, pickBestCandidate, type LyricCandidate } from "../lyrics/match";
import { callNetease } from "../online/netease/api";
import { normalizeNeteaseCommentPage } from "./normalize";
import type { CommentQueryPlan } from "./query";

/** 搜索单页条数，与歌词匹配保持一致 */
const SEARCH_LIMIT = 20;

/** 歌曲评论的资源类型 */
const SONG_RESOURCE_TYPE = "R_SO_4_";

/** 搜索结果里的单曲 */
interface SearchSong {
  id?: number;
  name?: string;
  ar?: { name?: string }[];
  al?: { name?: string };
  dt?: number;
}

/** 搜索结果响应体 */
interface SearchBody {
  result?: {
    songs?: SearchSong[];
  };
}

/**
 * 读取曲目自带的网易云 id
 * @param track - 当前歌曲
 * @returns 纯数字 id，非网易云曲目时为空串
 */
const ownSongId = (track: Track): string => {
  if (track.source !== "netease") return "";
  const id = track.extId || track.id;
  return /^\d+$/.test(id) ? id : "";
};

/**
 * 把搜索结果里的单曲转为匹配候选
 * @param song - 搜索结果单曲
 * @returns 候选，缺 id 或歌名时为 null
 */
const toCandidate = (song: SearchSong): LyricCandidate<string> | null => {
  const id = song.id === undefined ? "" : String(song.id);
  const name = song.name?.trim() ?? "";
  if (!id || !name) return null;
  return {
    name,
    artist: (song.ar ?? [])
      .map((artist) => artist.name ?? "")
      .filter(Boolean)
      .join(" / "),
    ...(song.al?.name ? { album: song.al.name } : {}),
    ...(song.dt ? { duration: song.dt } : {}),
    extra: id,
  };
};

/**
 * 解析歌曲对应的网易云 id
 *
 * 网易云曲目直接用自带 id；其他来源按歌名与全部歌手搜索一次，挑出最匹配的候选
 * @param track - 当前歌曲
 * @returns 网易云歌曲 id，匹配不到时为 null
 */
export const resolveNeteaseSongId = async (track: Track): Promise<string | null> => {
  const own = ownSongId(track);
  if (own) return own;

  const keyword = buildLyricSearchKeyword(track);
  if (!keyword) return null;

  const response = await callNetease("cloudsearch", {
    keywords: keyword,
    type: 1,
    limit: SEARCH_LIMIT,
  });
  const songs = (response.body as SearchBody | null)?.result?.songs;
  const candidates = (Array.isArray(songs) ? songs : [])
    .map(toCandidate)
    .filter((item): item is LyricCandidate<string> => item !== null);
  return pickBestCandidate(candidates, track)?.extra ?? null;
};

/**
 * 拉取一页网易云评论
 * @param track - 当前歌曲
 * @param plan - 归一化后的分页参数
 * @returns 通用评论分页
 */
export const fetchNeteaseComments = async (
  track: Track,
  plan: CommentQueryPlan,
): Promise<MusicCommentPage> => {
  const id = await resolveNeteaseSongId(track);
  if (!id) throw new Error(i18n.global.t("comments.noMatch"));

  const { body } = await callNetease(plan.type === "hot" ? "comment_hot" : "comment_music", {
    id,
    type: SONG_RESOURCE_TYPE,
    limit: plan.limit,
    offset: plan.offset,
  });
  return normalizeNeteaseCommentPage(body, plan.type, plan.page, plan.limit);
};
