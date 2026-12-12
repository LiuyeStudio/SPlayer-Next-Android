import { describe, expect, it } from "vitest";
import type { LyricLine } from "lyric-kit";

import { INTERLUDE_TEXT } from "./interlude";
import { buildPreviewWindow, fitPreviewRows } from "./previewWindow";

/**
 * 构造歌词行夹具
 * @param startTime - 行起始时间（毫秒）
 * @param endTime - 行结束时间（毫秒）
 * @param words - 逐字文本，空串代表没有实际文字
 * @param translatedLyric - 行翻译
 * @returns 可用于窗口切片的歌词行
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

describe("歌词预览窗口", () => {
  it("以当前行为中心取三行并标记首尾", () => {
    const lines = [
      makeLine(0, 1000, ["甲"]),
      makeLine(1000, 2000, ["乙"]),
      makeLine(2000, 3000, ["丙"]),
      makeLine(3000, 4000, ["丁"]),
      makeLine(4000, 5000, ["戊"]),
    ];

    const window = buildPreviewWindow(lines, 2, 3);

    expect(window.map((row) => row.text)).toEqual(["乙", "丙", "丁"]);
    expect(window.map((row) => row.key)).toEqual(["lyric-1", "lyric-2", "lyric-3"]);
    expect(window.map((row) => row.isCurrent)).toEqual([false, true, false]);
    expect(window.map((row) => row.isEdge)).toEqual([true, false, true]);
  });

  it("越界行补空文本并保留占位", () => {
    const lines = [makeLine(0, 1000, ["甲"]), makeLine(1000, 2000, ["乙"])];

    const window = buildPreviewWindow(lines, 0, 3);

    expect(window.map((row) => row.text)).toEqual(["", "甲", "乙"]);
    expect(window.map((row) => row.isCurrent)).toEqual([false, true, false]);

    const empty = buildPreviewWindow([], 0, 3);
    expect(empty.map((row) => row.text)).toEqual(["", "", ""]);
  });

  it("间奏行显示等待点", () => {
    const lines = [makeLine(0, 1000, ["甲"]), makeLine(1000, 4000), makeLine(4000, 5000, ["乙"])];

    const window = buildPreviewWindow(lines, 1, 3);

    expect(window.map((row) => row.text)).toEqual(["甲", INTERLUDE_TEXT, "乙"]);
    expect(window[1].isCurrent).toBe(true);
  });

  it("连续间奏行只出一次点，优先挂在当前行", () => {
    const lines = [makeLine(0, 1000), makeLine(1000, 4000), makeLine(4000, 5000, ["乙"])];

    const window = buildPreviewWindow(lines, 1, 3);

    expect(window.map((row) => row.text)).toEqual(["", INTERLUDE_TEXT, "乙"]);
  });

  it("连续间奏段不含当前行时留在最上面一行", () => {
    const lines = [
      makeLine(0, 1000),
      makeLine(1000, 2000),
      makeLine(2000, 3000, ["甲"]),
      makeLine(3000, 4000, ["乙"]),
      makeLine(4000, 5000, ["丙"]),
    ];

    const window = buildPreviewWindow(lines, 2, 5);

    expect(window.map((row) => row.text)).toEqual([INTERLUDE_TEXT, "", "甲", "乙", "丙"]);
  });
});

describe("折行时的窗口裁剪", () => {
  /** 三行窗口：上一句、当前句、下一句 */
  const rows = buildPreviewWindow(
    [makeLine(0, 1000, ["上一句"]), makeLine(0, 1000, ["当前句"]), makeLine(0, 1000, ["下一句"])],
    1,
    3,
  );

  it("当前行不折行时保留三行", () => {
    expect(fitPreviewRows(rows, false)).toHaveLength(3);
    expect(fitPreviewRows(rows, false).map((row) => row.isCurrent)).toEqual([false, true, false]);
  });

  it("当前行折成两行时让出最后一句，视觉仍是三行", () => {
    const fitted = fitPreviewRows(rows, true);
    expect(fitted).toHaveLength(2);
    expect(fitted[1].isCurrent).toBe(true);
    expect(fitted.map((row) => row.text)).toEqual(["上一句", "当前句"]);
  });
});
