import type { DownloadRequest } from "@shared/types/download";
import type { Track } from "@shared/types/player";
import { httpPlugin } from "../plugins/http";
import { storePlugin } from "../plugins/store";

/**
 * 写标签字段载荷，缺省字段不下发，原生侧按空值跳过
 */
export interface TagPayload {
  /** 标题 */
  title?: string;
  /** 歌手，多歌手用分隔符拼接 */
  artist?: string;
  /** 专辑名 */
  album?: string;
  /** 专辑歌手 */
  albumArtist?: string;
  /** 发行年份 */
  year?: number;
  /** 流派 */
  genre?: string;
  /** 曲目序号 */
  trackNumber?: number;
  /** 唱片序号 */
  discNumber?: number;
  /** 歌词文本，按纯文本写入 */
  lyrics?: string;
  /** 封面图片的本地路径，必须是应用私有目录或缓存目录内的 JPEG/PNG */
  coverPath?: string;
}

/** 多歌手分隔符，与桌面端标签写入保持一致 */
const ARTIST_SEPARATOR = "/";

/** 封面缓存文件名前缀，避免与其它缓存文件重名 */
const COVER_STEM = "download-cover";

/** 封面扩展名兜底值，原生侧按文件头校验真实格式 */
const DEFAULT_COVER_SUFFIX = "jpg";

/**
 * 去掉首尾空白，空串视为缺省
 * @param value - 原始文本
 * @returns 清理后的文本
 */
const cleanText = (value: string | undefined | null): string | undefined => {
  const text = value?.trim();
  return text ? text : undefined;
};

/**
 * 拼接歌手名
 * @param track - 曲目
 * @returns 歌手串，没有歌手时为 undefined
 */
const artistText = (track: Track): string | undefined => {
  const names = track.artists
    .map((artist) => cleanText(artist.name))
    .filter((name): name is string => !!name);
  return names.length > 0 ? names.join(ARTIST_SEPARATOR) : undefined;
};

/**
 * 校验正整数标签值
 * @param value - 待校验的数值
 * @returns 正整数原值，其余情况为 undefined
 */
const positiveInt = (value: number | undefined): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;

/**
 * 取发行年份
 * @param track - 曲目
 * @returns 年份，曲目与专辑都没有时为 undefined
 */
const yearValue = (track: Track): number | undefined =>
  positiveInt(track.year ?? track.album?.year);

/**
 * 从封面地址推断图片扩展名
 * @param url - 封面地址
 * @returns 扩展名，无法识别时用 jpg
 */
export const coverSuffix = (url: string): string => {
  const path = url.split("?")[0]?.split("#")[0] ?? "";
  const matched = /\.(jpe?g|png|webp)$/i.exec(path);
  if (!matched) return DEFAULT_COVER_SUFFIX;
  return matched[1].toLowerCase();
};

/**
 * 组装写标签载荷
 *
 * 只按下载选项下发对应字段：关闭元信息时不写文本标签，关闭封面时不传封面路径，
 * 全部关闭或没有任何可用字段时返回 null，调用方据此跳过原生调用
 * @param req - 下载请求
 * @param coverPath - 已落盘的封面路径
 * @returns 字段载荷，无需写入时为 null
 */
export const buildTagPayload = (
  req: DownloadRequest,
  coverPath: string | null,
): TagPayload | null => {
  const { embedCover, embedLyric, embedMeta } = req.tagOptions;
  const track = req.track;
  const payload: TagPayload = {};
  if (embedMeta) {
    payload.title = cleanText(track.title);
    payload.artist = artistText(track);
    payload.album = cleanText(track.album?.name);
    payload.albumArtist = cleanText(track.album?.artist);
    payload.year = yearValue(track);
    payload.genre = cleanText(track.genre);
    payload.trackNumber = positiveInt(track.track);
    payload.discNumber = positiveInt(track.disc);
  }
  if (embedLyric) payload.lyrics = cleanText(req.lyricText);
  if (embedCover && coverPath) payload.coverPath = coverPath;
  const values = Object.values(payload);
  return values.some((value) => value !== undefined) ? payload : null;
};

/**
 * 下载封面到缓存目录
 *
 * 封面缺失或下载失败只放弃内嵌封面，文本标签仍会写入
 * @param coverUrl - 封面地址
 * @param taskId - 任务 id，用于生成不重名的缓存文件
 * @returns 落盘路径，失败时为 null
 */
export const downloadCoverFile = async (
  coverUrl: string | undefined,
  taskId: string,
): Promise<string | null> => {
  if (!coverUrl || !/^https?:\/\//i.test(coverUrl)) return null;
  try {
    const response = await httpPlugin.request({
      url: coverUrl,
      saveTo: { filename: `${COVER_STEM}-${taskId}`, suffix: coverSuffix(coverUrl) },
    });
    return response.savedPath ?? null;
  } catch (error) {
    console.warn("[download] 封面下载失败，跳过内嵌封面", error);
    return null;
  }
};

/**
 * 删除标签用的临时封面
 * @param path - 封面路径
 */
const removeCoverFile = async (path: string): Promise<void> => {
  try {
    await storePlugin.remove({ path });
  } catch (error) {
    console.warn("[download] 临时封面清理失败", path, error);
  }
};

/**
 * 把曲目元信息与封面写入已落盘的音频文件
 *
 * 在文件进入目标目录之前就地写入，SAF 与 MediaStore 目标因此不必回读音频；
 * 任何失败都只记录日志，不影响已下载的音频
 * @param stagedPath - 下载完成后的临时音频路径
 * @param req - 下载请求
 * @returns 是否写入成功，未要求写标签时视为成功
 */
export const writeDownloadTags = async (
  stagedPath: string,
  req: DownloadRequest,
): Promise<boolean> => {
  const { embedCover, embedLyric, embedMeta } = req.tagOptions;
  if (!embedCover && !embedLyric && !embedMeta) return true;
  const coverPath = embedCover ? await downloadCoverFile(req.coverUrl, req.taskId) : null;
  const payload = buildTagPayload(req, coverPath);
  if (!payload) {
    if (coverPath) await removeCoverFile(coverPath);
    return true;
  }
  try {
    const result = await storePlugin.writeTags({ path: stagedPath, ...payload });
    if (!result.ok) {
      console.warn("[download] 标签写入失败", req.taskId, result.container, result.message);
    }
    return result.ok;
  } catch (error) {
    console.warn("[download] 标签写入异常", req.taskId, error);
    return false;
  } finally {
    if (coverPath) await removeCoverFile(coverPath);
  }
};
