import type { LyricLine } from "lyric-kit";

/**
 * 间奏占位文本
 *
 * 只能输出单行文本的界面（桌面歌词浮窗、通知栏）用三个点表示等待中的间奏
 */
export const INTERLUDE_TEXT = "···";

/**
 * 判断歌词行是否为间奏
 *
 * 间奏指只有时间跨度、没有任何文字的空词行（AMLL 生态里的 interlude），界面上应显示等待的点。
 * 有翻译或音译的行即使没有主歌词也要照常显示文字，因此不算间奏
 * @param line - 待判定的歌词行
 * @returns 该行没有文字内容且时间跨度有效时为 true
 */
export const isInterludeLine = (line: LyricLine): boolean => {
  if (line.endTime <= line.startTime) return false;
  if (line.translatedLyric.trim() || line.romanLyric.trim()) return false;

  return line.words.every((word) => !word.word.trim());
};

/**
 * 过滤掉间奏行，留下真正有文字的歌词
 *
 * 歌词引擎都靠相邻行之间的空白识别间奏，空词行占住时间区间后间隙会变成 0，间奏因此不显示
 * @param lines - 解析后的歌词行
 * @returns 不含间奏行的歌词行数组
 */
export const filterInterludeLines = (lines: LyricLine[]): LyricLine[] => {
  if (!lines.some(isInterludeLine)) return lines;

  return lines.filter((line) => !isInterludeLine(line));
};
