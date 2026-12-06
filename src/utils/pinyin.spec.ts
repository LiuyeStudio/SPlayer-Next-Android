import { describe, expect, it } from "vitest";
import { getPinyinInitials } from "./pinyin";

describe("拼音首字母", () => {
  it("常用字取声母", () => {
    expect(getPinyinInitials("幻", 1)).toBe("H");
    expect(getPinyinInitials("墨", 1)).toBe("M");
    expect(getPinyinInitials("念", 1)).toBe("N");
    expect(getPinyinInitials("稳", 1)).toBe("W");
    expect(getPinyinInitials("全", 1)).toBe("Q");
    expect(getPinyinInitials("爱", 1)).toBe("A");
  });

  it("英文单词取首字母，驼峰词拆开", () => {
    expect(getPinyinInitials("H", 2)).toBe("H");
    expect(getPinyinInitials("HelloWorld音源", 2)).toBe("HW");
    expect(getPinyinInitials("qqmusic", 2)).toBe("QQ");
  });

  it("空串、数字与标点不抛错", () => {
    expect(getPinyinInitials("", 2)).toBe("");
    expect(getPinyinInitials("v2.3.8", 2)).toBe("V");
    expect(getPinyinInitials("，。！", 2)).toBe("");
  });

  it("真实音源名取前两个字首字母", () => {
    expect(getPinyinInitials("幻音音源 v3")).toBe("HY");
    expect(getPinyinInitials("墨澜音乐源v2.3.8")).toBe("ML");
    expect(getPinyinInitials("念心音源 v1.0.2")).toBe("NX");
    expect(getPinyinInitials("稳定版音源 v1.0.3")).toBe("WD");
    expect(getPinyinInitials("全豆要-聚合音源-V4.1")).toBe("QD");
    expect(getPinyinInitials("HelloWorld音源")).toBe("HW");
  });
});
