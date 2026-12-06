import { describe, expect, it } from "vitest";
import { resolveAlias, uniquifyAliases } from "./aliases";

describe("音源别名", () => {
  it("内置平台沿用平台简写", () => {
    expect(resolveAlias({ platform: "netease" })).toBe("NCM");
    expect(resolveAlias({ platform: "qqmusic" })).toBe("QM");
    expect(resolveAlias({ platform: "kugou" })).toBe("KG");
  });

  it("常见 source key 走默认别名且大小写不敏感", () => {
    expect(resolveAlias({ source: "wy", name: "幻音音源 v3" })).toBe("WY");
    expect(resolveAlias({ source: "TX" })).toBe("TX");
    expect(resolveAlias({ source: "kw" })).toBe("KW");
    expect(resolveAlias({ source: "joox" })).toBe("JX");
  });

  it("没有默认别名时取展示名前两字拼音首字母", () => {
    expect(resolveAlias({ source: "hy", name: "幻音音源 v3" })).toBe("HY");
    expect(resolveAlias({ source: "ml", name: "墨澜音乐源v2.3.8" })).toBe("ML");
    expect(resolveAlias({ source: "nx", name: "念心音源 v1.0.2" })).toBe("NX");
    expect(resolveAlias({ source: "hw", name: "HelloWorld音源" })).toBe("HW");
  });

  it("首字母算不出时用 source key 截断兜底", () => {
    expect(resolveAlias({ source: "abc", name: "123" })).toBe("ABC");
    expect(resolveAlias({ source: "custom", name: "，。" })).toBe("CUS");
  });

  it("重名别名从第二个起追加序号", () => {
    expect(uniquifyAliases(["WY", "WY", "WY"])).toEqual(["WY", "WY2", "WY3"]);
    expect(uniquifyAliases(["NCM", "WY", "WY", "WY2"])).toEqual(["NCM", "WY", "WY2", "WY22"]);
  });
});
