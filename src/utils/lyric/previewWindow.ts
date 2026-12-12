import type { LyricLine } from "lyric-kit";
import { findLyricIndex } from "lyric-kit";

import { INTERLUDE_GAP_MS, INTERLUDE_TEXT, isBlankLyricLine } from "./interlude";

/** 歌词预览窗口中的一行 */
export interface PreviewLyricLine {
  /** 渲染用的唯一 key，越界行也保留原始序号 */
  key: string;
  /** 显示文本，等待段为 INTERLUDE_TEXT，越界行为空串 */
  text: string;
  /** 是否为当前播放行，界面据此放大字号并加高亮 */
  isCurrent: boolean;
  /** 是否为窗口首尾行，界面据此套模糊与降透明度 */
  isEdge: boolean;
}

/**
 * 取歌词行的纯文本
 * @param line - 原始歌词行，越界处为 null
 * @returns 逐字片段拼接后的行文本
 */
const textOf = (line: LyricLine | null): string =>
  line?.words.map((word) => word.word).join("") ?? "";

/**
 * 判断播放时间是否落在相邻两句之间的等待段
 *
 * 等待段是上一句唱完到下一句开口之间的空档。没有空白行做标记时，短于阈值的空档只是换句停顿，
 * 不能出等待点；时间还在上一句的演唱区间内时也不能出，否则歌词没唱完就提前跳到了点
 * 首句开口之前的前奏没有上一句可比较，整段时间都算等待段
 * @param lines - 已剔除空白行的歌词行
 * @param blankGaps - 与歌词行同下标，标记该行之后是否夹着空白行
 * @param index - 当前行索引，早于首句时为 -1
 * @param position - 当前播放时间（毫秒）
 * @returns 处于等待段时为 true
 */
const isInInterludeGap = (
  lines: LyricLine[],
  blankGaps: boolean[],
  index: number,
  position: number,
): boolean => {
  // 首句之前的前奏同样属于等待段，整段前奏都出等待点
  if (index < 0) return lines.length > 0 && position < lines[0].startTime;
  if (index >= lines.length - 1) return false;

  const current = lines[index];
  const next = lines[index + 1];

  if (position < current.endTime) return false;

  return blankGaps[index] || next.startTime - current.endTime >= INTERLUDE_GAP_MS;
};

/**
 * 按播放时间取以当前行为中心的歌词预览窗口
 *
 * 解析结果里的空白行不直接渲染，而是并入「上一句唱完到下一句开口」的等待段：空白行本身就是
 * 歌词文件给出的间奏标记，它撑开的空档再短也出等待点。LRC 的空白时间戳只用于截断上一句的结束
 * 时间，解析后自己会被丢弃，这类歌词没有可用的空白行，只能靠相邻两句的空档长度判定。落在等待
 * 段时中间一行换成等待点，上下两行分别是空档前后的两句
 * @param lines - 解析后的原始歌词行
 * @param position - 当前播放时间（毫秒），已叠加歌词偏移
 * @param size - 窗口行数，取奇数
 * @returns 按显示顺序排列的窗口行
 */
export const buildPreviewWindow = (
  lines: LyricLine[],
  position: number,
  size: number,
): PreviewLyricLine[] => {
  const half = Math.floor(size / 2);
  const displayLines: LyricLine[] = [];
  const blankGaps: boolean[] = [];

  for (const line of lines) {
    if (!isBlankLyricLine(line)) {
      displayLines.push(line);
      blankGaps.push(false);
      continue;
    }

    // 首句之前的空白行没有对应的上一句，标记落不到等待段上
    if (displayLines.length > 0) blankGaps[displayLines.length - 1] = true;
  }

  const currentIndex = findLyricIndex(displayLines, position);
  const waiting = isInInterludeGap(displayLines, blankGaps, currentIndex, position);
  const rows: PreviewLyricLine[] = [];

  for (let offset = -half; offset <= half; offset += 1) {
    // 等待段里当前行被等待点顶掉，它两侧的真句各让出半个窗口
    const index = waiting && offset < 0 ? currentIndex + offset + 1 : currentIndex + offset;
    const line = index >= 0 && index < displayLines.length ? displayLines[index] : null;
    const interlude = waiting && offset === 0;
    let key = `lyric-empty-${offset}`;
    if (interlude) key = `lyric-wait-${currentIndex}`;
    else if (line !== null) key = `lyric-${index}`;

    rows.push({
      key,
      text: interlude ? INTERLUDE_TEXT : textOf(line),
      isCurrent: offset === 0,
      isEdge: Math.abs(offset) === half,
    });
  }

  return rows;
};

/**
 * 构造等待歌词时的预览窗口
 *
 * 加载中与无歌词都没有可显示的行，但版式不能退回小字提示：占位文案挂到当前行，
 * 上下两行留空，字号、行高与高亮规则与正常歌词完全一致
 * @param text - 占位文案
 * @param size - 窗口行数，取奇数
 * @returns 按显示顺序排列的窗口行
 */
export const buildWaitingWindow = (text: string, size: number): PreviewLyricLine[] => {
  const half = Math.floor(size / 2);

  return Array.from({ length: size }, (_, index) => ({
    key: `lyric-waiting-${index}`,
    text: index === half ? text : "",
    isCurrent: index === half,
    isEdge: index === 0 || index === size - 1,
  }));
};

/**
 * 按当前行是否折行裁剪窗口，保证视觉行数恒定
 *
 * 当前行折成两行时仍占窗口里的一行位置，所以要让出末尾一句，否则整块会从三行变四行
 * @param rows - 完整窗口行，当前行位于正中
 * @param currentWrapped - 当前行是否折成了两行
 * @returns 实际渲染的窗口行
 */
export const fitPreviewRows = (
  rows: PreviewLyricLine[],
  currentWrapped: boolean,
): PreviewLyricLine[] => (currentWrapped ? rows.slice(0, -1) : rows);
