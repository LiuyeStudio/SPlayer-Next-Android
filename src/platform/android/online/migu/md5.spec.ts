import { describe, expect, it } from "vitest";
import { md5 } from "./md5";

describe("MG MD5", () => {
  it.each([
    ["", "d41d8cd98f00b204e9800998ecf8427e"],
    ["abc", "900150983cd24fb0d6963f7d28e17f72"],
    ["周杰伦", "7a8941058aaf4df5147042ce104568da"],
    ["The quick brown fox jumps over the lazy dog", "9e107d9d372bb6826bd81d3542a419d6"],
  ])("计算 %s 的摘要", (input, expected) => {
    expect(md5(input)).toBe(expected);
  });

  it("超过 55 字节时进入第二个分组", () => {
    expect(md5("0123456789".repeat(6))).toBe("1ced811af47ead374872fcca9d73dd71");
  });
});
