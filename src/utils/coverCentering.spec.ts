import { describe, expect, it } from "vitest";
import { shouldCenterCover } from "./coverCentering";

describe("自动居中封面判定", () => {
  it("关闭设置时永不居中", () => {
    expect(shouldCenterCover(false, false, false)).toBe(false);
    expect(shouldCenterCover(false, true, false)).toBe(false);
  });

  it("有歌词时保持原布局", () => {
    expect(shouldCenterCover(true, true, false)).toBe(false);
    // 切歌时歌词正在加载，上一首的歌词已被清空，此时也不能居中
    expect(shouldCenterCover(true, true, true)).toBe(false);
  });

  it("歌词仍在加载时不提前居中，避免先居中再跳回", () => {
    expect(shouldCenterCover(true, false, true)).toBe(false);
  });

  it("歌词已加载完且确实没有歌词时才居中并收起歌词区域", () => {
    expect(shouldCenterCover(true, false, false)).toBe(true);
  });
});
