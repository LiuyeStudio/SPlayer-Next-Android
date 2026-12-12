import type { AudioQuality } from "@shared/types/player";

/** 音质等级 */
export type QualityLevel = "hi-res" | "lossless" | "hq" | "sq" | "lq";

/** 无损编解码器 */
const LOSSLESS_CODECS = new Set(["flac", "alac", "ape", "wav", "aiff", "wavpack", "tta"]);

/**
 * 判断编解码器是否为无损格式
 * @param codec - 编解码器名称
 * @returns 是否为无损格式
 */
export const isLosslessCodec = (codec: string): boolean => LOSSLESS_CODECS.has(codec.toLowerCase());

/** 等级短码文案 */
export const QUALITY_LABELS: Record<QualityLevel, string> = {
  "hi-res": "Hi-Res",
  lossless: "Lossless",
  hq: "HQ",
  sq: "SQ",
  lq: "LQ",
};

/** 可下载音质档位（由强到弱） */
export const DOWNLOAD_QUALITY_LEVELS: readonly QualityLevel[] = [
  "hi-res",
  "lossless",
  "hq",
  "sq",
  "lq",
];

/**
 * 判断给定值是否为具体音质档位
 * @param value - 待判断的值
 * @returns 是否为 hi-res / lossless / hq / sq / lq 之一
 */
export const isQualityLevel = (value: unknown): value is QualityLevel =>
  typeof value === "string" && (DOWNLOAD_QUALITY_LEVELS as readonly string[]).includes(value);

/** 设置里未指定具体音质时的兜底档位 */
export const FALLBACK_DOWNLOAD_QUALITY: QualityLevel = "lossless";

/**
 * 把设置里的下载音质解析成可下发的具体档位
 * @param quality - 设置里的下载音质
 * @returns 具体档位；空值与未知值回落到兜底档位
 */
export const resolveDownloadQuality = (quality: string | null | undefined): QualityLevel =>
  isQualityLevel(quality) ? quality : FALLBACK_DOWNLOAD_QUALITY;

/** 等级完整文案 */
const QUALITY_FULL_LABELS: Record<QualityLevel, string> = {
  "hi-res": "Hi-Res",
  lossless: "Lossless",
  hq: "High Quality",
  sq: "Standard Quality",
  lq: "Low Quality",
};

/**
 * 判断音质等级；信息不全时回落到 LQ
 * @param quality - AudioQuality；undefined / 无 codec 时按最低档处理
 * @returns 音质等级
 */
export const getQualityLevel = (quality: AudioQuality | undefined): QualityLevel => {
  if (!quality || !quality.codec || quality.codec === "unknown") return "lq";
  const isLossless = isLosslessCodec(quality.codec);
  if (isLossless) {
    if (quality.sampleRate >= 96000 && quality.bitsPerSample >= 24) return "hi-res";
    return "lossless";
  }
  const kbps = quality.bitRate / 1000;
  if (kbps >= 320) return "hq";
  if (kbps >= 192) return "sq";
  return "lq";
};

/**
 * 取音质等级短码文案
 * @param quality - 音质信息；缺少信息时使用默认 LQ
 * @returns 短码文案（LQ / SQ / HQ / Lossless / Hi-Res）
 */
export const getQualityLabel = (quality: AudioQuality | undefined): string =>
  QUALITY_LABELS[getQualityLevel(quality)];

/**
 * 取音质等级完整文案
 * @param quality - 音质信息；缺少信息时使用默认 Low Quality
 * @returns 完整文案（Low Quality / Standard Quality / High Quality / Lossless / Hi-Res）
 */
export const getQualityFullLabel = (quality: AudioQuality | undefined): string =>
  QUALITY_FULL_LABELS[getQualityLevel(quality)];

/** 是否为无损级别（hi-res 或 lossless） */
export const isLosslessQuality = (quality: AudioQuality | undefined): boolean => {
  const level = getQualityLevel(quality);
  return level === "hi-res" || level === "lossless";
};
