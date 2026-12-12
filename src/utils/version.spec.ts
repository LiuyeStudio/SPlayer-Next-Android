import { describe, expect, it } from "vitest";
import { compareVersion } from "./version";

describe("版本号比较", () => {
  it("按数字段比较而不是按字符串比较", () => {
    expect(compareVersion("1.2.10", "1.2.9")).toBeGreaterThan(0);
    expect(compareVersion("1.2.9", "1.2.10")).toBeLessThan(0);
  });

  it("忽略 v 前缀", () => {
    expect(compareVersion("v1.3.0", "1.2.9")).toBeGreaterThan(0);
    expect(compareVersion("v1.2.9", "1.2.9")).toBe(0);
  });

  it("预发布低于同名正式版", () => {
    expect(compareVersion("1.2.9-beta", "1.2.9")).toBeLessThan(0);
    expect(compareVersion("1.2.9", "1.2.9-beta")).toBeGreaterThan(0);
  });

  it("相同版本返回 0", () => {
    expect(compareVersion("1.2.9", "1.2.9")).toBe(0);
    expect(compareVersion("1.2.9", "v1.2.9")).toBe(0);
  });
});
