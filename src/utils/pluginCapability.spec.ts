import { describe, expect, it } from "vitest";
import type { SourceCapability } from "@shared/types/plugin";
import { supportsSearch } from "./pluginCapability";

const capabilityOf = (actions: SourceCapability["actions"]): SourceCapability => ({
  name: "测试音源",
  actions,
});

describe("supportsSearch", () => {
  it("声明 musicSearch 时视为支持搜索", () => {
    expect(supportsSearch(capabilityOf(["musicUrl", "musicSearch"]))).toBe(true);
  });

  it("只声明取址时视为不支持搜索", () => {
    expect(supportsSearch(capabilityOf(["musicUrl"]))).toBe(false);
  });

  it("音源缺省或动作缺失时不支持搜索", () => {
    expect(supportsSearch(undefined)).toBe(false);
    expect(supportsSearch(null)).toBe(false);
    expect(supportsSearch({ name: "空音源", actions: undefined as never })).toBe(false);
  });
});
