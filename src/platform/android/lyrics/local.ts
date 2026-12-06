/**
 * 本地歌词
 *
 * 只处理音频同目录的外挂歌词：内嵌歌词已由原生媒体探测随 `TrackDetail.embeddedLyric` 带出，
 * 这里负责列出同名候选文件并按用户设定的格式顺序取第一个能读到的文本
 */

import type { LyricFormat } from "lyric-kit";
import type { Track } from "@shared/types/player";
import { libraryPlugin } from "../plugins/library";

/** 扩展名到歌词格式的映射，`txt` 视为纯文本歌词 */
const SIDECAR_FORMATS: Record<string, LyricFormat> = {
  lrc: "lrc",
  txt: "lrc",
  ttml: "ttml",
  lys: "lys",
  qrc: "qrc",
  krc: "krc",
  yrc: "yrc",
  ass: "ass",
  srt: "srt",
};

/** 外挂歌词文件 */
export interface ExternalLyricFile {
  /** 可读地址，content:// 或 file:// */
  path: string;
  /** 歌词格式 */
  format: LyricFormat;
}

/**
 * 由文件名推断歌词格式
 * @param name - 文件名
 * @returns 歌词格式，扩展名不受支持时为 null
 */
const formatOfName = (name: string): LyricFormat | null => {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return SIDECAR_FORMATS[extension] ?? null;
};

/**
 * 列出音频同目录的外挂歌词文件
 * @param uri - 音频地址
 * @returns 歌词文件列表，目录不可读时为空数组
 */
export const findSidecarLyricFiles = async (uri: string): Promise<ExternalLyricFile[]> => {
  try {
    const { items } = await libraryPlugin.findSidecarLyrics({ uri });
    return items.flatMap((item) => {
      const format = formatOfName(item.name);
      return format ? [{ path: item.path, format }] : [];
    });
  } catch (error) {
    console.warn("[lyrics] 查找外挂歌词失败", error);
    return [];
  }
};

/**
 * 读取歌词文件文本
 * @param uri - 歌词文件地址
 * @returns 歌词文本，读取失败或为空时为 null
 */
export const readLyricText = async (uri: string): Promise<string | null> => {
  try {
    const { text } = await libraryPlugin.readLyricText({ uri });
    return text.trim() ? text : null;
  } catch (error) {
    console.warn("[lyrics] 读取歌词文件失败", error);
    return null;
  }
};

/**
 * 按格式偏好匹配本地外挂歌词
 * @param track - 当前歌曲
 * @param order - 用户设置的格式顺序
 * @returns 歌词文本，无可用文件时为 null
 */
export const matchLocalLyric = async (
  track: Track,
  order: readonly LyricFormat[],
): Promise<string | null> => {
  const uri = track.path;
  if (!uri) return null;

  const files = await findSidecarLyricFiles(uri);
  if (files.length === 0) return null;

  const rank = (format: LyricFormat): number => {
    const index = order.indexOf(format);
    return index < 0 ? order.length : index;
  };
  const sorted = [...files].sort((left, right) => rank(left.format) - rank(right.format));

  for (const file of sorted) {
    const text = await readLyricText(file.path);
    if (text) return text;
  }
  return null;
};
