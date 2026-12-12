import { describe, expect, it } from "vitest";
import type { LyricLine } from "lyric-kit";

import { INTERLUDE_TEXT } from "./interlude";
import { buildPreviewWindow, buildWaitingWindow, fitPreviewRows } from "./previewWindow";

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
  it("以当前播放行为中心取三行并标记首尾", () => {
    const lines = [
      makeLine(0, 1000, ["甲"]),
      makeLine(1000, 2000, ["乙"]),
      makeLine(2000, 3000, ["丙"]),
      makeLine(3000, 4000, ["丁"]),
      makeLine(4000, 5000, ["戊"]),
    ];

    const window = buildPreviewWindow(lines, 2500, 3);

    expect(window.map((row) => row.text)).toEqual(["乙", "丙", "丁"]);
    expect(window.map((row) => row.key)).toEqual(["lyric-1", "lyric-2", "lyric-3"]);
    expect(window.map((row) => row.isCurrent)).toEqual([false, true, false]);
    expect(window.map((row) => row.isEdge)).toEqual([true, false, true]);
  });

  it("越界行补空文本并保留占位", () => {
    const lines = [makeLine(0, 1000, ["甲"]), makeLine(1000, 2000, ["乙"])];

    const head = buildPreviewWindow(lines, 0, 3);
    expect(head.map((row) => row.text)).toEqual(["", "甲", "乙"]);
    expect(head.map((row) => row.isEdge)).toEqual([true, false, true]);

    const tail = buildPreviewWindow(lines, 3500, 3);
    expect(tail.map((row) => row.text)).toEqual(["甲", "乙", ""]);
    expect(tail.map((row) => row.isCurrent)).toEqual([false, true, false]);

    const empty = buildPreviewWindow([], 0, 3);
    expect(empty.map((row) => row.text)).toEqual(["", "", ""]);
  });

  it("只有翻译的行照常显示文字，不并入等待段", () => {
    const lines = [
      makeLine(0, 1000, ["甲"]),
      makeLine(1000, 2000, [], "译文"),
      makeLine(2000, 3000, ["乙"]),
    ];

    const window = buildPreviewWindow(lines, 1500, 3);

    expect(window.map((row) => row.text)).toEqual(["甲", "", "乙"]);
    expect(window[1].isCurrent).toBe(true);
  });

  it("零时长空白行夹在两句之间时，空档显示等待点", () => {
    const lines = [
      makeLine(10000, 12000, ["上一句"]),
      makeLine(12000, 12000),
      makeLine(20000, 28000, ["下一句"]),
    ];

    const window = buildPreviewWindow(lines, 15000, 3);

    expect(window.map((row) => row.text)).toEqual(["上一句", INTERLUDE_TEXT, "下一句"]);
    expect(window.map((row) => row.key)).toEqual(["lyric-0", "lyric-wait-0", "lyric-1"]);
    expect(window.map((row) => row.isCurrent)).toEqual([false, true, false]);
    expect(window.map((row) => row.isEdge)).toEqual([true, false, true]);
  });

  it("没有空白行、相邻两句空档 8 秒时同样显示等待点", () => {
    const lines = [makeLine(10000, 12000, ["上一句"]), makeLine(20000, 28000, ["下一句"])];

    const window = buildPreviewWindow(lines, 15000, 3);

    expect(window.map((row) => row.text)).toEqual(["上一句", INTERLUDE_TEXT, "下一句"]);
    expect(window[1].isCurrent).toBe(true);
  });

  it("上一句唱完的那一刻进入等待段，下一句开口时退出", () => {
    const lines = [makeLine(10000, 12000, ["上一句"]), makeLine(20000, 28000, ["下一句"])];

    expect(buildPreviewWindow(lines, 11999, 3)[1].text).toBe("上一句");
    expect(buildPreviewWindow(lines, 12000, 3)[1].text).toBe(INTERLUDE_TEXT);
    expect(buildPreviewWindow(lines, 19999, 3)[1].text).toBe(INTERLUDE_TEXT);
    expect(buildPreviewWindow(lines, 20000, 3)[1].text).toBe("下一句");
  });

  it("上一句演唱期间不提前出等待点", () => {
    const lines = [makeLine(10000, 12000, ["上一句"]), makeLine(20000, 28000, ["下一句"])];

    const window = buildPreviewWindow(lines, 11000, 3);

    expect(window.map((row) => row.text)).toEqual(["", "上一句", "下一句"]);
    expect(window[1].isCurrent).toBe(true);
  });

  it("相邻两句空档不足阈值时按换句处理，不误判为间奏", () => {
    const lines = [makeLine(1000, 2000, ["甲"]), makeLine(2300, 3300, ["乙"])];

    const window = buildPreviewWindow(lines, 2100, 3);

    expect(window.map((row) => row.text)).toEqual(["", "甲", "乙"]);
    expect(window[1].isCurrent).toBe(true);
  });

  it("空白行标出的空档再短也算等待段", () => {
    const lines = [makeLine(0, 1000, ["甲"]), makeLine(1000, 2500), makeLine(2500, 3500, ["乙"])];

    expect(buildPreviewWindow(lines, 999, 3).map((row) => row.text)).toEqual(["", "甲", "乙"]);
    expect(buildPreviewWindow(lines, 1000, 3).map((row) => row.text)).toEqual([
      "甲",
      INTERLUDE_TEXT,
      "乙",
    ]);
    expect(buildPreviewWindow(lines, 2400, 3)[1].text).toBe(INTERLUDE_TEXT);
  });

  it("首尾的空白行不造出等待段", () => {
    const lines = [makeLine(0, 500), makeLine(500, 1500, ["甲"]), makeLine(1500, 4000)];

    const window = buildPreviewWindow(lines, 2000, 3);

    expect(window.map((row) => row.text)).toEqual(["", "甲", ""]);
  });

  it("首句开口之前的前奏整段显示等待点", () => {
    const lines = [makeLine(1000, 2000, ["甲"]), makeLine(9000, 10000, ["乙"])];

    const window = buildPreviewWindow(lines, 500, 3);

    expect(window.map((row) => row.text)).toEqual(["", INTERLUDE_TEXT, "甲"]);
    expect(window.map((row) => row.key)).toEqual(["lyric-empty--1", "lyric-wait--1", "lyric-0"]);
    expect(window.map((row) => row.isCurrent)).toEqual([false, true, false]);
    expect(window.map((row) => row.isEdge)).toEqual([true, false, true]);
  });

  it("首句开口时退出前奏等待点", () => {
    const lines = [makeLine(1000, 2000, ["甲"]), makeLine(9000, 10000, ["乙"])];

    const window = buildPreviewWindow(lines, 1000, 3);

    expect(window.map((row) => row.text)).toEqual(["", "甲", "乙"]);
    expect(window[1].isCurrent).toBe(true);
  });
});

describe("等待歌词的占位窗口", () => {
  it("占位文案落在当前行，上下两行留空但仍占三行高度", () => {
    const rows = buildWaitingWindow("歌词加载中", 3);

    expect(rows.map((row) => row.text)).toEqual(["", "歌词加载中", ""]);
    expect(rows.map((row) => row.isCurrent)).toEqual([false, true, false]);
    expect(rows.map((row) => row.isEdge)).toEqual([true, false, true]);
    expect(new Set(rows.map((row) => row.key)).size).toBe(3);
  });

  it("行数由窗口尺寸决定，占位始终居中且只有一行有文字", () => {
    const rows = buildWaitingWindow("暂无歌词", 5);

    expect(rows.map((row) => row.isCurrent)).toEqual([false, false, true, false, false]);
    expect(rows.filter((row) => row.text !== "")).toHaveLength(1);
  });

  it("占位窗口与正常歌词共用折行裁剪规则", () => {
    const rows = buildWaitingWindow("歌词加载中", 3);

    expect(fitPreviewRows(rows, true)).toHaveLength(2);
  });
});

describe("折行时的窗口裁剪", () => {
  /** 三行窗口：上一句、当前句、下一句 */
  const rows = buildPreviewWindow(
    [
      makeLine(0, 1000, ["上一句"]),
      makeLine(1000, 2000, ["当前句"]),
      makeLine(2000, 3000, ["下一句"]),
    ],
    1500,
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

  it("等待点折行时同样让出末句，等待点仍是当前行", () => {
    const waiting = buildPreviewWindow(
      [makeLine(0, 1000, ["上一句"]), makeLine(9000, 10000, ["下一句"])],
      5000,
      3,
    );

    const fitted = fitPreviewRows(waiting, true);
    expect(fitted.map((row) => row.text)).toEqual(["上一句", INTERLUDE_TEXT]);
    expect(fitted[1].isCurrent).toBe(true);
  });
});
