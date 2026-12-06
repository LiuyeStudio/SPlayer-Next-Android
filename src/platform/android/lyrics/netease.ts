/**
 * 网易云歌词
 *
 * 走渲染层已有的 eapi 通道：已登录时 lyric_new 会给逐字歌词（yrc），匿名时只有明文 lrc。
 * 搜索用 cloudsearch，候选按歌名 / 歌手 / 时长与当前曲目比对
 */

import type { LyricMatchResult, LyricSearchCandidate } from "@shared/types/lyrics";
import type { Track } from "@shared/types/player";
import { callNetease } from "../online/netease/api";
import {
  buildLyricSearchKeyword,
  pickBestCandidate,
  getCandidateTags,
  type LyricCandidate,
} from "./match";
import { forgetMatchId, getMatchId, setMatchId } from "./store";

/** 搜索单页条数 */
const SEARCH_LIMIT = 20;

/** 歌词响应里的一段文本 */
interface LyricPart {
  lyric?: string;
}

/** 歌词接口响应体 */
interface LyricBody {
  lrc?: LyricPart;
  tlyric?: LyricPart;
  romalrc?: LyricPart;
  yrc?: LyricPart;
  ytlrc?: LyricPart;
  yromalrc?: LyricPart;
}

/** 搜索结果里的单曲 */
interface SearchSong {
  id?: number;
  name?: string;
  ar?: { name?: string }[];
  al?: { name?: string };
  dt?: number;
}

/**
 * 读取一段歌词文本
 * @param part - 接口返回的文本段
 * @returns 去空白后的文本，空内容时为 null
 */
const readPart = (part: LyricPart | undefined): string | null => {
  const text = part?.lyric?.trim();
  return text ? text : null;
};

/**
 * 判断文本是否为网易云的新版 JSON 歌词
 * @param text - 歌词文本
 * @returns 以 JSON 对象开头时为 true
 */
const isRichJson = (text: string): boolean => text.startsWith("{");

/**
 * 调一次歌词接口
 * @param name - 接口名
 * @param id - 歌曲 id
 * @returns 响应体，请求失败时为 null
 */
const callLyric = async (name: string, id: string): Promise<LyricBody | null> => {
  try {
    const response = await callNetease(name, { id });
    return (response.body ?? null) as LyricBody | null;
  } catch (error) {
    console.warn(`[lyrics] 网易云 ${name} 失败`, error);
    return null;
  }
};

/**
 * 把接口响应组装成歌词结果
 * @param body - 歌词响应体
 * @param format - 主歌词格式
 * @param content - 主歌词文本
 * @returns 歌词匹配结果
 */
const buildResult = (body: LyricBody, format: "yrc" | "lrc", content: string): LyricMatchResult => {
  const wordTimed = format === "yrc";
  const translation = wordTimed
    ? (readPart(body.ytlrc) ?? readPart(body.tlyric))
    : readPart(body.tlyric);
  const romaji = wordTimed
    ? (readPart(body.yromalrc) ?? readPart(body.romalrc))
    : readPart(body.romalrc);
  return {
    platform: "netease",
    format,
    content,
    ...(translation ? { translation, translationFormat: "lrc" as const } : {}),
    ...(romaji ? { romaji, romajiFormat: "lrc" as const } : {}),
  };
};

/**
 * 按 id 取网易云歌词
 * @param id - 网易云歌曲 id
 * @returns 歌词结果，无歌词时为 null
 */
export const fetchNeteaseLyric = async (id: string): Promise<LyricMatchResult | null> => {
  const fresh = await callLyric("lyric_new", id);
  const yrc = readPart(fresh?.yrc);
  if (fresh && yrc) return buildResult(fresh, "yrc", yrc);

  const freshLrc = readPart(fresh?.lrc);
  if (fresh && freshLrc && !isRichJson(freshLrc)) return buildResult(fresh, "lrc", freshLrc);

  const legacy = await callLyric("lyric", id);
  const lrc = readPart(legacy?.lrc);
  if (!legacy || !lrc || isRichJson(lrc)) return null;
  return buildResult(legacy, "lrc", lrc);
};

/**
 * 把搜索响应的单曲归一化为候选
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
 * 按关键词搜索网易云歌词候选
 * @param keyword - 搜索关键词
 * @param track - 当前歌曲，用于评分与标记自动匹配的候选
 * @returns 候选列表，搜索失败时为空数组
 */
export const searchNeteaseCandidates = async (
  keyword: string,
  track: Track,
): Promise<LyricSearchCandidate[]> => {
  let songs: SearchSong[] = [];
  try {
    const response = await callNetease("cloudsearch", {
      keywords: keyword,
      type: 1,
      limit: SEARCH_LIMIT,
    });
    const result = (response.body as { result?: { songs?: SearchSong[] } } | null)?.result;
    songs = Array.isArray(result?.songs) ? result.songs : [];
  } catch (error) {
    console.warn("[lyrics] 网易云搜索失败", error);
    return [];
  }

  const candidates = songs
    .map(toCandidate)
    .filter((item): item is LyricCandidate<string> => item !== null);
  const best = pickBestCandidate(candidates, track);
  const autoIds = [
    getMatchId(track, "netease"),
    ...(track.source === "netease" ? [track.id, track.extId] : []),
  ].filter((id): id is string => Boolean(id));

  return candidates.map((candidate) => ({
    platform: "netease",
    id: candidate.extra,
    name: candidate.name,
    artist: candidate.artist,
    ...(candidate.album ? { album: candidate.album } : {}),
    ...(candidate.duration ? { duration: candidate.duration } : {}),
    tags: getCandidateTags(candidate, track),
    best: best?.extra === candidate.extra,
    autoMatched: autoIds.includes(candidate.extra),
  }));
};

/**
 * 按歌曲元数据匹配网易云歌词
 *
 * 先查已记录的校准结果，再搜索并挑最匹配的候选，命中后记住映射
 * @param track - 当前歌曲
 * @returns 歌词结果，无匹配时为 null
 */
export const matchNeteaseByQuery = async (track: Track): Promise<LyricMatchResult | null> => {
  const remembered = getMatchId(track, "netease");
  if (remembered) {
    const hit = await fetchNeteaseLyric(remembered);
    if (hit) return hit;
    forgetMatchId(track, "netease");
  }

  const candidates = await searchNeteaseCandidates(buildLyricSearchKeyword(track), track);
  const best = candidates.find((candidate) => candidate.best);
  if (!best) return null;
  const hit = await fetchNeteaseLyric(best.id);
  if (!hit) return null;
  setMatchId(track, "netease", best.id);
  return hit;
};
