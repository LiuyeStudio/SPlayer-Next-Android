import { describe, expect, it } from "vitest";
import { nextPlayMode, resolvePlayMode } from "./playMode";

describe("播放模式", () => {
  it("随机开启时优先表达为随机播放", () => {
    expect(resolvePlayMode("list", "on")).toBe("shuffle");
    expect(resolvePlayMode("one", "on")).toBe("shuffle");
  });

  it("随机关闭时回落到循环模式", () => {
    expect(resolvePlayMode("list", "off")).toBe("list");
    expect(resolvePlayMode("one", "off")).toBe("one");
  });

  it("按列表循环 → 单曲循环 → 随机播放 → 列表循环依次推进", () => {
    expect(nextPlayMode("list")).toBe("one");
    expect(nextPlayMode("one")).toBe("shuffle");
    expect(nextPlayMode("shuffle")).toBe("list");
  });
});
