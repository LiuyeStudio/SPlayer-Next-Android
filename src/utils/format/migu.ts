import type { AudioQuality, Track, TrackFee } from "@shared/types/player";
import type { MgQuality, MgRawSong } from "@shared/types/platform/migu";

/** 音质档位由强到弱，解析结果按此顺序取最高可用项 */
const QUALITY_RANK: MgQuality[] = ["flac24bit", "flac", "320k", "128k"];

/** formatType 到内部档位的映射，AV3A 等未收录格式忽略 */
const FORMAT_TYPE_MAP: Record<string, MgQuality | undefined> = {
  ZQ24: "flac24bit",
  SQ: "flac",
  HQ: "320k",
  PQ: "128k",
};

/** 封面与歌词字段可能是相对路径，需要补站点前缀 */
const ASSET_PREFIX = "https://d.musicapp.migu.cn";

/**
 * 解析 audioFormats 得到最高可用音质
 * @param song - 咪咕歌曲
 * @returns 音质、文件大小与档位，全部缺失时为 undefined
 */
const mgTrackQuality = (
  song: MgRawSong,
): { quality: AudioQuality; fileSize?: number; type: MgQuality } | undefined => {
  const formats = (song.audioFormats ?? [])
    .map((format) => ({
      type: FORMAT_TYPE_MAP[format.formatType ?? ""],
      size: Number(format.asize ?? format.isize ?? 0) || undefined,
    }))
    .filter((entry): entry is { type: MgQuality; size: number | undefined } => !!entry.type)
    .sort((a, b) => QUALITY_RANK.indexOf(a.type) - QUALITY_RANK.indexOf(b.type));
  const best = formats[0];
  if (!best) return undefined;
  const lossless = best.type === "flac" || best.type === "flac24bit";
  return {
    type: best.type,
    fileSize: best.size,
    quality: {
      codec: lossless ? "flac" : "mp3",
      sampleRate: best.type === "flac24bit" ? 96000 : 44100,
      channels: 2,
      bitsPerSample: best.type === "flac24bit" ? 24 : 16,
      bitRate: lossless ? 0 : best.type === "320k" ? 320000 : 128000,
    },
  };
};

/**
 * 将咪咕试听/下载标记转换为应用层等级
 * @param song - 咪咕歌曲
 * @returns 付费等级
 */
const mgTrackFee = (song: MgRawSong): TrackFee => {
  const tags = [...(song.showTags ?? []), ...(song.downloadTags ?? [])].map((tag) =>
    tag.toLowerCase(),
  );
  if (tags.some((tag) => tag.includes("vip"))) return 1;
  if (song.restrictType === 1) return 1;
  return 0;
};

/**
 * 把相对路径补成绝对地址
 * @param value - 接口给出的地址
 * @returns 可访问的地址，空值时为 undefined
 */
const mgAssetUrl = (value: string | undefined): string | undefined => {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return undefined;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `${ASSET_PREFIX}${trimmed}`;
};

/**
 * 将咪咕歌曲转换为统一 Track 对象
 * @param song - 咪咕歌曲
 * @returns Track 实例
 */
export const mgSongToTrack = (song: MgRawSong): Track => {
  const audio = mgTrackQuality(song);
  // img3 尺寸最大，接口对没有大图的曲目会回空串而不是缺字段，因此逐个取第一个非空值
  const cover = [song.img3, song.img2, song.img1]
    .map((value) => mgAssetUrl(value))
    .find((value): value is string => !!value);
  const albumId = (song.albumId || "").trim();
  const albumName = (song.album || "").trim();
  const copyrightId = (song.copyrightId || "").trim();

  return {
    id: String(song.songId ?? copyrightId),
    extId: copyrightId || undefined,
    source: "migu",
    title: song.name || song.songName || "",
    artists: (song.singerList ?? []).map((singer) => ({
      id: singer.id !== undefined ? String(singer.id) : singer.name || undefined,
      name: singer.name ?? "",
    })),
    album: albumName ? { id: albumId || undefined, name: albumName, cover } : undefined,
    duration: Number(song.duration ?? 0) * 1000,
    quality: audio?.quality,
    fileSize: audio?.fileSize,
    fee: mgTrackFee(song),
    cover,
  };
};

/**
 * 将咪咕歌曲列表批量转换为统一 Track 列表
 * @param songs - 咪咕歌曲数组
 * @returns Track 数组
 */
export const mgSongsToTracks = (songs: MgRawSong[] | undefined): Track[] =>
  songs?.map(mgSongToTrack) ?? [];
