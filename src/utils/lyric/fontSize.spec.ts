import { describe, expect, it } from "vitest";

import {
  FULL_SCREEN_FONT_MAX_VW,
  FULL_SCREEN_FONT_MIN_PX,
  PREVIEW_FONT_MAX_PX,
  PREVIEW_FONT_MIN_PX,
  buildCompactFontSizeCss,
  resolvePreviewFontSize,
} from "./fontSize";

/** 常见手机视口宽度（px），用于核对两处字号的相对关系 */
const PHONE_WIDTHS = [360, 393, 412];

describe("封面页歌词预览字号", () => {
  it("默认设置 48 取到上限", () => {
    expect(resolvePreviewFontSize(48)).toBe(PREVIEW_FONT_MAX_PX);
  });

  it("超出范围时收敛在预览区间内", () => {
    expect(resolvePreviewFontSize(80)).toBe(PREVIEW_FONT_MAX_PX);
    expect(resolvePreviewFontSize(12)).toBe(PREVIEW_FONT_MIN_PX);
    expect(resolvePreviewFontSize(2)).toBe(PREVIEW_FONT_MIN_PX);
  });

  it("设置值非法时使用兜底字号", () => {
    expect(resolvePreviewFontSize(Number.NaN)).toBe(18);
    expect(resolvePreviewFontSize(0)).toBe(18);
    expect(resolvePreviewFontSize(-10)).toBe(18);
  });

  it("结果始终为区间内的整数", () => {
    for (const size of [12, 20, 30, 36, 48, 60, 80]) {
      const value = resolvePreviewFontSize(size);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(PREVIEW_FONT_MIN_PX);
      expect(value).toBeLessThanOrEqual(PREVIEW_FONT_MAX_PX);
    }
  });
});

describe("窄屏全屏歌词字号表达式", () => {
  it("按视口宽度收敛，并保留下限", () => {
    expect(buildCompactFontSizeCss("48px")).toBe(
      `clamp(${FULL_SCREEN_FONT_MIN_PX}px, 48px, ${FULL_SCREEN_FONT_MAX_VW}vw)`,
    );
  });

  it("自适应字号表达式同样可用", () => {
    expect(buildCompactFontSizeCss("calc(48 / 1080 * 100vh)")).toBe(
      `clamp(${FULL_SCREEN_FONT_MIN_PX}px, calc(48 / 1080 * 100vh), ${FULL_SCREEN_FONT_MAX_VW}vw)`,
    );
  });
});

describe("两处字号的相对关系", () => {
  it("常见手机宽度下全屏歌词都比封面页预览大", () => {
    const preview = resolvePreviewFontSize(48);
    for (const width of PHONE_WIDTHS) {
      const fullScreen = (width * FULL_SCREEN_FONT_MAX_VW) / 100;
      expect(fullScreen).toBeGreaterThan(preview);
    }
  });
});
