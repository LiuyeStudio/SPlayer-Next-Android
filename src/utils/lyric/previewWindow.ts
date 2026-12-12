import type { LyricLine } from "lyric-kit";

import { INTERLUDE_TEXT, isInterludeLine } from "./interlude";

/** 歌词预览窗口中的一行 */
export interface PreviewLyricLine {
  /** 渲染用的唯一 key，越界行也保留原始序号 */
  key: string;
  /** 显示文本，间奏行为 INTERLUDE_TEXT，越界行为空串 */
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
 * 取以当前行为中心的歌词预览窗口
 *
 * 间奏判定基于原始歌词行：窗口只是下标平移，切片前后拿到的是同一个行对象，判定结果一致。
 * 连续间奏行属于同一段空白，只保留一行显示等待点，优先挂在当前行上
 * @param lines - 解析后的原始歌词行
 * @param currentIndex - 当前行索引，超出范围时整窗补空行
 * @param size - 窗口行数，取奇数
 * @returns 按显示顺序排列的窗口行
 */
export const buildPreviewWindow = (
  lines: LyricLine[],
  currentIndex: number,
  size: number,
): PreviewLyricLine[] => {
  const half = Math.floor(size / 2);
  const rows: PreviewLyricLine[] = [];
  const interludes: boolean[] = [];

  for (let offset = -half; offset <= half; offset += 1) {
    const index = currentIndex + offset;
    const line = index >= 0 && index < lines.length ? lines[index] : null;
    const interlude = line !== null && isInterludeLine(line);

    rows.push({
      key: `lyric-${index}`,
      text: interlude ? INTERLUDE_TEXT : textOf(line),
      isCurrent: offset === 0,
      isEdge: Math.abs(offset) === half,
    });
    interludes.push(interlude);
  }

  let start = 0;
  while (start < rows.length) {
    if (!interludes[start]) {
      start += 1;
      continue;
    }

    let end = start;
    while (end + 1 < rows.length && interludes[end + 1]) end += 1;

    // 当前行在数组中的下标正好是 half，同一段间奏优先由当前行出点，否则留在最上面一行
    const keep = start <= half && half <= end ? half : start;
    for (let index = start; index <= end; index += 1) {
      if (index !== keep) rows[index].text = "";
    }

    start = end + 1;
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
