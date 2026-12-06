import type { RepeatMode, ShuffleMode } from "@shared/types/player";

/** 合并随机与循环后的播放模式 */
export type PlayMode = "list" | "one" | "shuffle";

/**
 * 由循环与随机状态解析当前播放模式，随机优先
 * @param repeatMode - 循环模式
 * @param shuffleMode - 随机模式
 * @returns 当前播放模式
 */
export const resolvePlayMode = (repeatMode: RepeatMode, shuffleMode: ShuffleMode): PlayMode =>
  shuffleMode === "on" ? "shuffle" : repeatMode;

/**
 * 计算下一个播放模式：列表循环 → 单曲循环 → 随机播放 → 列表循环
 * @param mode - 当前播放模式
 * @returns 下一个播放模式
 */
export const nextPlayMode = (mode: PlayMode): PlayMode => {
  if (mode === "list") return "one";
  if (mode === "one") return "shuffle";
  return "list";
};
