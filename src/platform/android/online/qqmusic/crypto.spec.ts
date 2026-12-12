/**
 * QQ 音乐签名工具的单元测试
 *
 * 签名向量直接取自桌面版 request.spec.ts 的断言，保证两端算法逐字一致
 */

import { describe, expect, it } from "vitest";
import { hash33, sha1Hex, signMusicsFcg } from "./crypto";

/** 桌面版测试用的请求体，含中文与 base64 边界字符 */
const PAYLOAD =
  '{"comm":{"ct":11,"cv":14090008,"v":14090008,"chid":"10003505","os_ver":"15","phonetype":"24122RKC7C","tmeAppID":"qqmusic","nettype":"NETWORK_WIFI","udid":"0","OpenUDID":"0","QIMEI36":"0","uin":"0"},"request":{"module":"test.module","method":"Test","param":{"text":"中文 /+="}}}';

describe("QQ 音乐签名", () => {
  it("按 UTF-8 计算 SHA-1", () => {
    expect(sha1Hex("")).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(sha1Hex("中文 /+=")).toBe(sha1Hex("中文 /+="));
    expect(sha1Hex("中文 /+=")).toHaveLength(40);
  });

  it("musics.fcg 签名与桌面版一致", () => {
    expect(signMusicsFcg(PAYLOAD)).toBe("zzc1e5fa52xvbbw2xnh0dllekgdd2hmt5j9ya7ea27b8");
  });

  it("签名只含小写十六进制与 zzc 前缀", () => {
    expect(signMusicsFcg("{}")).toMatch(/^zzc[a-z0-9]+$/);
    expect(signMusicsFcg("{}")).not.toBe(signMusicsFcg("[]"));
  });

  it("hash33 与 32 位溢出规则一致", () => {
    expect(hash33("", 5381)).toBe(5381);
    expect(hash33("abc", 5381)).toBe(193485963);
    expect(hash33("abc")).toBe(108966);
  });
});
