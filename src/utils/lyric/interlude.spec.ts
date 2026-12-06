import { describe, expect, it } from "vitest";
import type { LyricLine } from "lyric-kit";

import { INTERLUDE_TEXT, filterInterludeLines, isInterludeLine } from "./interlude";

/**
 * 构造歌词行夹具
 * @param startTime - 行起始时间（毫秒）
 * @param endTime - 行结束时间（毫秒）
 * @param words - 逐字文本，空串代表没有实际文字
 * @param translatedLyric - 行翻译
 * @returns 可用于判定的歌词行
 */
const makeLine = (
  startTime: number,
  endTime: number,
  words: string[] = [],
  translatedLyric = "",
): LyricLine => ({
  startTime,
  endTime,
  words: words.map((word, index) => ({
    word,
    startTime: startTime + index,
    endTime: endTime - index,
  })),
  translatedLyric,
  romanLyric: "",
  isBG: false,
  isDuet: false,
});

describe("间奏行判定", () => {
  it("没有文字但有时间跨度的行是间奏", () => {
    expect(isInterludeLine(makeLine(4000, 7500))).toBe(true);
    expect(isInterludeLine(makeLine(4000, 7500, [" ", "  "]))).toBe(true);
  });

  it("有歌词的行不是间奏", () => {
    expect(isInterludeLine(makeLine(1000, 3000, ["正文"]))).toBe(false);
  });

  it("只有翻译没有主歌词的行不是间奏", () => {
    expect(isInterludeLine(makeLine(1000, 3000, [], "译文"))).toBe(false);
  });

  it("时间跨度无效的行不是间奏", () => {
    expect(isInterludeLine(makeLine(2000, 2000))).toBe(false);
  });

  it("过滤间奏行时保留其余歌词，无间奏时返回原数组", () => {
    const plain = [makeLine(0, 1000, ["甲"]), makeLine(1000, 2000, ["乙"])];
    expect(filterInterludeLines(plain)).toBe(plain);

    const withInterlude = [plain[0], makeLine(1000, 5000), plain[1]];
    expect(filterInterludeLines(withInterlude)).toEqual(plain);
  });

  it("单行文本界面使用的占位文本是三个点", () => {
    expect(INTERLUDE_TEXT).toBe("···");
  });
});
