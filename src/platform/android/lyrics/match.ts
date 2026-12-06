/**
 * 歌词候选匹配
 *
 * 移植自桌面端 `electron/main/apis/common/lyric/utils.ts`：各平台搜索返回的候选结构不同，
 * 归一化成本结构后用 pickBestCandidate 挑出最匹配当前 track 的那一条
 */

import type { LyricCandidateTag } from "@shared/types/lyrics";
import type { Track } from "@shared/types/player";

/** 归一化后的候选项 */
export interface LyricCandidate<Extra = unknown> {
  name: string;
  artist: string;
  album?: string;
  /** 毫秒 */
  duration?: number;
  extra: Extra;
}

/** 子串命中时短串占长串的最低长度比，过低视为巧合 */
const NAME_CONTAIN_MIN_RATIO = 0.34;

/** 时长视为接近的容差 */
const DURATION_CLOSE_MS = 5000;

/** 时长差超过该值即可确认不是同一首 */
const DURATION_FAR_MS = 20000;

/**
 * 归一化文本用于比较
 * @param text - 原始文本
 * @returns 去掉分隔符、标点与空白后的文本
 */
export const normalize = (text: string | undefined | null): string => {
  if (!text) return "";
  return text.toLowerCase().replace(/[、&;，,/|()·・\s\-_'"‘’“”`~!?？！.。]+/g, "");
};

/**
 * 双向 includes 命中
 * @param left - 文本一
 * @param right - 文本二
 * @returns 任一方向包含时为 true
 */
const bothContains = (left: string, right: string): boolean =>
  left.length > 0 && right.length > 0 && (left.includes(right) || right.includes(left));

/**
 * 拆分候选歌手文本
 * @param text - 原始歌手串
 * @returns 归一化后的歌手列表
 */
const splitArtists = (text: string | undefined | null): string[] =>
  (text ?? "")
    .split(/[、&;，,/|·・]+/g)
    .map(normalize)
    .filter(Boolean);

/**
 * Track 全部歌手归一化
 * @param track - 歌曲信息
 * @returns 归一化歌手列表
 */
export const normalizeTrackArtists = (track: Track): string[] =>
  (track.artists ?? []).map((artist) => normalize(artist.name)).filter(Boolean);

/**
 * 拼装歌词搜索关键词，带上全部歌手以减少同名异歌手候选
 * @param track - 歌曲信息
 * @returns 搜索关键词
 */
export const buildLyricSearchKeyword = (track: Track): string =>
  [track.title, (track.artists ?? []).map((artist) => artist.name).join(" ")]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");

/**
 * 取 TTML 搜索文本，接口对歌手匹配不稳定，默认只搜歌名
 * @param keyword - 用户输入或自动拼装的关键词
 * @param track - 歌曲信息
 * @returns 实际搜索文本，用户改过的关键词原样使用
 */
export const getTTMLSearchText = (keyword: string, track: Track): string =>
  normalize(keyword) === normalize(buildLyricSearchKeyword(track)) ? track.title : keyword;

/**
 * 判断候选歌手与歌曲歌手是否有交集
 * @param candidateArtist - 候选歌手串
 * @param trackArtists - 归一化后的歌曲歌手列表
 * @returns exact 表示全等，contains 表示双向包含
 */
const artistMatches = (
  candidateArtist: string | undefined | null,
  trackArtists: readonly string[],
): { exact: boolean; contains: boolean } => {
  if (trackArtists.length === 0) return { exact: false, contains: false };
  const candFull = normalize(candidateArtist);
  const candParts = splitArtists(candidateArtist);
  if (!candFull) return { exact: false, contains: false };
  const exact = trackArtists.some(
    (artist) => candFull === artist || candParts.some((part) => part === artist),
  );
  if (exact) return { exact: true, contains: false };
  const contains = trackArtists.some(
    (artist) =>
      artist.length >= 2 &&
      (bothContains(candFull, artist) || candParts.some((part) => bothContains(part, artist))),
  );
  return { exact: false, contains };
};

/**
 * 时长是否接近
 * @param leftMs - 时长一
 * @param rightMs - 时长二
 * @returns 差距在容差内时为 true
 */
const durationClose = (leftMs?: number, rightMs?: number): boolean => {
  if (!leftMs || !rightMs) return false;
  return Math.abs(leftMs - rightMs) <= DURATION_CLOSE_MS;
};

/**
 * 时长差是否大到能确认不是同一首
 * @param leftMs - 时长一
 * @param rightMs - 时长二
 * @returns 超过上限时为 true
 */
const durationFar = (leftMs?: number, rightMs?: number): boolean => {
  if (!leftMs || !rightMs) return false;
  return Math.abs(leftMs - rightMs) > DURATION_FAR_MS;
};

/**
 * 列出候选与歌曲吻合的方面，判断标准与自动匹配的打分一致
 * @param candidate - 候选
 * @param track - 歌曲信息
 * @returns 吻合项
 */
export const getCandidateTags = <E>(
  candidate: LyricCandidate<E>,
  track: Track,
): LyricCandidateTag[] => {
  const tags: LyricCandidateTag[] = [];
  const name = normalize(candidate.name);
  if (name && name === normalize(track.title)) tags.push("name");
  const artist = artistMatches(candidate.artist, normalizeTrackArtists(track));
  if (artist.exact || artist.contains) tags.push("artist");
  if (durationClose(candidate.duration, track.duration)) tags.push("duration");
  return tags;
};

/**
 * 从候选列表里挑出最匹配 track 的那一个
 *
 * 硬性条件：歌名全等或双向包含且长度比达标、时长差距不超过上限、歌曲有歌手时必须有交集；
 * 打分：歌名全等 +10 / 子串 +4，歌手全等 +5 / 包含 +2，专辑全等 +2，时长接近 +3
 * @param candidates - 候选列表
 * @param track - 歌曲信息
 * @returns 最佳候选，无匹配时为 null
 */
export const pickBestCandidate = <E>(
  candidates: LyricCandidate<E>[],
  track: Track,
): LyricCandidate<E> | null => {
  const trackName = normalize(track.title);
  const trackArtists = normalizeTrackArtists(track);
  const trackAlbum = normalize(track.album?.name);
  const trackDuration = track.duration;

  let best: LyricCandidate<E> | null = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    const candName = normalize(candidate.name);
    const candAlbum = normalize(candidate.album);

    const nameExact = candName.length > 0 && candName === trackName;
    if (!nameExact) {
      if (!bothContains(candName, trackName)) continue;
      const longer = Math.max(candName.length, trackName.length);
      const shorter = Math.min(candName.length, trackName.length);
      if (shorter / longer < NAME_CONTAIN_MIN_RATIO) continue;
    }

    if (durationFar(candidate.duration, trackDuration)) continue;

    const artist = artistMatches(candidate.artist, trackArtists);
    if (trackArtists.length > 0 && !artist.exact && !artist.contains) continue;
    // 置信度地板：歌名仅子串命中时必须有歌手或时长佐证，否则视为巧合
    if (
      !nameExact &&
      !artist.exact &&
      !artist.contains &&
      !durationClose(candidate.duration, trackDuration)
    ) {
      continue;
    }

    let score = nameExact ? 10 : 4;
    if (artist.exact) score += 5;
    else if (artist.contains) score += 2;
    if (trackAlbum && candAlbum === trackAlbum) score += 2;
    if (durationClose(candidate.duration, trackDuration)) score += 3;

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
};
