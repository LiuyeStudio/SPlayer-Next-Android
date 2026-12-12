import { describe, expect, it } from "vitest";
import { buildMirrorUrls, normalizeMirror } from "./update-mirror";

const ORIGIN =
  "https://github.com/LiuyeStudio/SPlayer-Next-Mobile/releases/download/v1.2.2/app.apk";

describe("normalizeMirror", () => {
  it("补齐尾部斜杠并去掉首尾空白", () => {
    expect(normalizeMirror("https://ghfast.top")).toBe("https://ghfast.top/");
    expect(normalizeMirror("  https://ghfast.top/proxy/  ")).toBe("https://ghfast.top/proxy/");
  });

  it("不是 http(s) 地址时视为无效", () => {
    expect(normalizeMirror("ghfast.top")).toBe("");
    expect(normalizeMirror("ftp://ghfast.top/")).toBe("");
    expect(normalizeMirror("")).toBe("");
  });
});

describe("buildMirrorUrls", () => {
  it("加速地址在前，原始地址兜底", () => {
    expect(buildMirrorUrls(ORIGIN, ["https://ghfast.top"])).toEqual([
      `https://ghfast.top/${ORIGIN}`,
      ORIGIN,
    ]);
  });

  it("检查更新时原始地址优先", () => {
    expect(buildMirrorUrls(ORIGIN, ["https://ghfast.top"], true)).toEqual([
      ORIGIN,
      `https://ghfast.top/${ORIGIN}`,
    ]);
  });

  it("保持填写顺序并去掉无效与重复项", () => {
    expect(
      buildMirrorUrls(ORIGIN, ["https://b.top/", "ghfast.top", "https://a.top", "https://b.top"]),
    ).toEqual([`https://b.top/${ORIGIN}`, `https://a.top/${ORIGIN}`, ORIGIN]);
  });

  it("没有配置加速地址时只返回原始地址", () => {
    expect(buildMirrorUrls(ORIGIN, [])).toEqual([ORIGIN]);
  });
});
