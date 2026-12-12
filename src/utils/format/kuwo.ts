import type { AudioQuality, Track, TrackFee } from "@shared/types/player";
import type { KwQuality, KwQualityEntry, KwRawSong } from "@shared/types/platform/kuwo";
import { kwRidOf } from "@shared/utils/platformIds";

/** 音质档位由强到弱，解析结果按此顺序取最高可用项 */
const QUALITY_RANK: KwQuality[] = ["flac24bit", "flac", "320k", "128k"];

/** 接口给出的文件大小是带单位的字符串，如 `34.55Mb` */
const SIZE_PATTERN = /^([\d.]+)\s*(K|M|G)?B?$/i;

/** 封面路径首段是尺寸，如 `120/s4s11/89/774616642.jpg` */
const COVER_PREFIX = "https://img2.kuwo.cn/star/albumcover/300/";

/**
 * 解析接口给出的文件大小
 * @param value - 形如 `34.55Mb` 的字符串
 * @returns 字节数，无法解析时为 undefined
 */
const parseSize = (value: string | undefined): number | undefined => {
  const match = value ? SIZE_PATTERN.exec(value.trim()) : null;
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return undefined;
  const unit = (match[2] ?? "").toUpperCase();
  const scale = unit === "G" ? 1024 ** 3 : unit === "M" ? 1024 ** 2 : unit === "K" ? 1024 : 1;
  return Math.round(amount * scale);
};

/**
 * 解析 MINFO 音质串
 * @param info - 形如 `level:ff,bitrate:2000,format:flac,size:34.55Mb;level:p,...` 的串
 * @returns 按档位归并后的音质列表
 */
export const kwParseQualities = (info: string | undefined): KwQualityEntry[] => {
  if (!info) return [];
  const entries: KwQualityEntry[] = [];
  for (const segment of info.split(";")) {
    const fields = new Map<string, string>();
    for (const pair of segment.split(",")) {
      const index = pair.indexOf(":");
      if (index <= 0) continue;
      fields.set(pair.slice(0, index).trim().toLowerCase(), pair.slice(index + 1).trim());
    }
    const codec = (fields.get("format") ?? "").toLowerCase();
    const bitRate = Number(fields.get("bitrate") ?? 0) || 0;
    if (!codec || !bitRate) continue;
    const type: KwQuality =
      codec === "flac" || codec === "mflac"
        ? bitRate >= 2000
          ? "flac24bit"
          : "flac"
        : bitRate >= 320
          ? "320k"
          : "128k";
    if (entries.some((entry) => entry.type === type)) continue;
    entries.push({
      type,
      bitRate,
      codec: type === "flac" || type === "flac24bit" ? "flac" : "mp3",
      fileSize: parseSize(fields.get("size")),
    });
  }
  return entries.sort((a, b) => QUALITY_RANK.indexOf(a.type) - QUALITY_RANK.indexOf(b.type));
};

/**
 * 从搜索结果里挑最高可用音质
 * @param song - 酷我歌曲
 * @returns 音质与对应文件大小
 */
const kwTrackQuality = (
  song: KwRawSong,
): { quality: AudioQuality; fileSize?: number } | undefined => {
  const best = kwParseQualities(song.N_MINFO ?? song.MINFO)[0];
  if (!best) return undefined;
  return {
    quality: {
      codec: best.codec,
      sampleRate: best.type === "flac24bit" ? 96000 : 44100,
      channels: 2,
      bitsPerSample: best.type === "flac24bit" ? 24 : 16,
      bitRate: best.bitRate * 1000,
    },
    fileSize: best.fileSize,
  };
};

/**
 * 将酷我付费标识转换为应用层等级
 * @param song - 酷我歌曲
 * @returns 付费等级
 */
const kwTrackFee = (song: KwRawSong): TrackFee => {
  const pay = song.payInfo;
  if (!pay) return 0;
  if (pay.feeType?.album === 1 || pay.paytype === 2) return 4;
  if (pay.feeType?.song === 1 || pay.feeType?.vip === 1 || pay.paytype === 1) return 1;
  return 0;
};

/**
 * 把 web_albumpic_short 补成可用封面地址
 * @param song - 酷我歌曲
 * @returns 封面地址，没有封面时为 undefined
 */
const kwCoverUrl = (song: KwRawSong): string | undefined => {
  const short = (song.web_albumpic_short ?? "").trim();
  if (!short) return undefined;
  const segments = short.split("/").filter(Boolean);
  if (segments.length > 1 && /^\d+$/.test(segments[0])) segments.shift();
  return `${COVER_PREFIX}${segments.join("/")}`;
};

/**
 * 将酷我歌曲转换为统一 Track 对象
 * @param song - 酷我歌曲
 * @returns Track 实例
 */
export const kwSongToTrack = (song: KwRawSong): Track => {
  const audio = kwTrackQuality(song);
  const names = (song.ARTIST || song.AARTIST || "").split("&").filter(Boolean);
  const ids = (song.ARTISTID || "").split("&");
  const artists = names.map((name, index) => ({
    id: ids.length === names.length ? ids[index] : name,
    name,
  }));
  const albumId = (song.ALBUMID || "").trim();
  const albumName = (song.ALBUM || "").trim();
  const cover = kwCoverUrl(song);
  const duration = Number(song.DURATION ?? 0) * 1000;

  return {
    id: kwRidOf(song.MUSICRID ?? ""),
    source: "kuwo",
    title: song.SONGNAME || song.NAME || "",
    artists,
    album: albumName ? { id: albumId || undefined, name: albumName, cover } : undefined,
    duration,
    quality: audio?.quality,
    fileSize: audio?.fileSize,
    fee: kwTrackFee(song),
    cover,
  };
};

/**
 * 将酷我歌曲列表批量转换为统一 Track 列表
 * @param songs - 酷我歌曲数组
 * @returns Track 数组
 */
export const kwSongsToTracks = (songs: KwRawSong[] | undefined): Track[] =>
  songs?.map(kwSongToTrack) ?? [];
