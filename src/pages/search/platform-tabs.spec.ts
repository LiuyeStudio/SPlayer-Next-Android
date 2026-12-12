import { describe, expect, it } from "vitest";
import type { PluginAction, PluginInfo, SourceCapability } from "@shared/types/plugin";
import {
  assignLabels,
  buildPlatformTabs,
  collectPluginEntries,
  planPluginSearch,
  pluginTabKey,
  platformOfSource,
  resolveSelectionKey,
  type BuiltinPlatformTab,
} from "./platform-tabs";

const neteaseTab: BuiltinPlatformTab = {
  key: "netease",
  label: "WY",
  title: "网易云音乐",
  platform: "netease",
};

const qqTab: BuiltinPlatformTab = {
  key: "qqmusic",
  label: "QM",
  title: "QQ 音乐",
  platform: "qqmusic",
};

const kugouTab: BuiltinPlatformTab = {
  key: "kugou",
  label: "KG",
  title: "酷狗音乐",
  platform: "kugou",
};

const ALL_PLATFORMS = ["netease", "qqmusic", "kugou"] as const;

/**
 * 构造单条音源能力
 * @param name - 音源展示名
 * @param actions - 音源支持的动作
 * @returns 音源能力声明
 */
const source = (name: string, actions: PluginAction[]): SourceCapability => ({ name, actions });

/**
 * 构造已就绪的插件
 * @param id - 插件标识
 * @param name - 插件展示名
 * @param sources - 插件上报的音源能力
 * @returns 插件信息
 */
const readyPlugin = (
  id: string,
  name: string,
  sources: Record<string, SourceCapability>,
): PluginInfo => ({
  manifest: {
    id,
    name,
    version: "1.0.0",
    grant: [],
    apiLevel: 1,
    hash: "hash",
    installedAt: 0,
    fileName: `${id}.js`,
  },
  enabled: true,
  status: { state: "ready", sources },
});

describe("音源平台分组", () => {
  it("多插件的多个平台各自成为一个 tab，并覆盖同名内置平台", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab, qqTab, kugouTab],
      plugins: [
        readyPlugin("p1", "幻音音源", {
          wy: source("网易云音乐", ["musicSearch", "musicUrl"]),
          kw: source("酷我音乐", ["musicUrl"]),
        }),
        readyPlugin("p2", "念心音源", {
          tx: source("QQ 音乐", ["musicSearch"]),
          kg: source("酷狗音乐", ["musicSearch"]),
        }),
      ],
      onlineAvailable: true,
      usablePlatforms: ALL_PLATFORMS,
    });

    // kw 只声明了取址，不参与平台聚合，内置平台全部被可搜索的插件平台顶替
    expect(tabs.map((tab) => tab.key)).toEqual([
      "platform:netease",
      "platform:qqmusic",
      "platform:kugou",
    ]);
    expect(tabs.map((tab) => tab.label)).toEqual(["WY", "TX", "KG"]);
    expect(tabs.map((tab) => tab.usable)).toEqual([true, true, true]);
    expect(tabs[0].title).toBe("网易云音乐 · 幻音音源 (p1/wy)");
  });

  it("只实现取址的音源不再占位，搜索直接回退内置平台", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab, kugouTab],
      plugins: [
        readyPlugin("p1", "杰翔聚合音源", {
          wy: source("网易云音乐", ["musicUrl"]),
          kg: source("酷狗音乐", ["musicUrl"]),
        }),
      ],
      onlineAvailable: true,
      usablePlatforms: ALL_PLATFORMS,
    });

    expect(tabs.map((tab) => tab.key)).toEqual(["netease", "kugou"]);
    expect(tabs.every((tab) => tab.usable)).toBe(true);
    expect(tabs.every((tab) => tab.entries === undefined)).toBe(true);
  });

  it("同一平台的 wy / WY 合并成一个 tab，只声明取址的写法不参与聚合", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [
        readyPlugin("p1", "幻音音源", { wy: source("网易云音乐", ["musicSearch"]) }),
        readyPlugin("p2", "念心音源", {
          WY: source("网易云音乐", ["musicSearch"]),
          netease: source("网易云音乐", ["musicUrl"]),
        }),
      ],
      onlineAvailable: true,
      usablePlatforms: ["netease"],
    });

    expect(tabs).toHaveLength(1);
    expect(tabs[0].key).toBe(pluginTabKey("wy"));
    expect(tabs[0].entries?.map((entry) => entry.source)).toEqual(["wy", "WY"]);
    expect(tabs[0].title).toBe("网易云音乐 · 幻音音源 (p1/wy) / 网易云音乐 · 念心音源 (p2/WY)");
  });

  it("平台覆盖判断只看能出结果的音源，未就绪插件不会隐藏内置平台", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [
        {
          ...readyPlugin("p1", "幻音音源", {}),
          status: { state: "loading" },
        },
      ],
      knownSources: { p1: { kw: source("酷我音乐", ["musicSearch"]) } },
      onlineAvailable: true,
      usablePlatforms: ["netease"],
    });

    expect(tabs.map((tab) => tab.key)).toEqual(["netease", "plugin:kw"]);
    expect(tabs[1].usable).toBe(false);
    expect(tabs[1].reason).toBe("loading");
  });
});

describe("非搜索型音源", () => {
  it("只有声明了搜索的音源才进平台列表", () => {
    const entries = collectPluginEntries([
      readyPlugin("p1", "杰翔聚合音源", {
        wy: source("网易云音乐", ["musicUrl"]),
        kw: source("酷我音乐", ["musicSearch", "musicUrl"]),
      }),
    ]);

    expect(entries.map((entry) => entry.source)).toEqual(["kw"]);
    expect(entries[0].searchable).toBe(true);
  });

  it("只实现取址的 wy 音源整组隐藏，留给内置网易云处理", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [readyPlugin("p1", "六音音源", { wy: source("网易云音乐", ["musicUrl"]) })],
      onlineAvailable: true,
      usablePlatforms: ["netease"],
    });

    expect(tabs.map((tab) => tab.key)).toEqual(["netease"]);
    expect(tabs[0].usable).toBe(true);
    expect(tabs[0].reason).toBeUndefined();
    expect(planPluginSearch([], { onlineAvailable: true, usablePlatforms: ["netease"] })).toEqual({
      targets: [],
    });
  });

  it("没有官方平台可兜底的取址音源也不会留下不可用的平台", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [readyPlugin("p1", "六音音源", { tx: source("QQ 音乐", ["musicUrl"]) })],
      onlineAvailable: true,
      usablePlatforms: ["netease"],
    });

    expect(tabs.map((tab) => tab.key)).toEqual(["netease"]);
    expect(tabs[0].usable).toBe(true);
  });

  it("插件声明搜索能力时只走插件，不再扇出官方接口", () => {
    const entries = collectPluginEntries([
      readyPlugin("p1", "幻音音源", {
        wy: source("网易云音乐", ["musicSearch", "musicUrl"]),
      }),
    ]);

    expect(
      planPluginSearch(entries, {
        onlineAvailable: true,
        usablePlatforms: ALL_PLATFORMS,
      }),
    ).toEqual({ targets: [{ pluginId: "p1", source: "wy" }] });
  });

  it("同一插件重复声明同一音源时只保留一个搜索目标", () => {
    const capability = source("网易云音乐", ["musicSearch"]);
    const entries = collectPluginEntries([
      readyPlugin("p1", "幻音音源", { wy: capability }),
      readyPlugin("p1", "幻音音源", { wy: capability }),
    ]);

    expect(entries).toHaveLength(2);
    expect(
      planPluginSearch(entries, {
        onlineAvailable: true,
        usablePlatforms: ALL_PLATFORMS,
      }).targets,
    ).toEqual([{ pluginId: "p1", source: "wy" }]);
  });
});

describe("别名唯一性", () => {
  it("与内置平台简写冲突时改用插件名首字母", () => {
    const tabs = buildPlatformTabs({
      builtin: [kugouTab],
      plugins: [
        { ...readyPlugin("p1", "念心音源", {}), enabled: false, status: { state: "disabled" } },
      ],
      knownSources: { p1: { kg: source("酷狗音乐", ["musicSearch"]) } },
      onlineAvailable: false,
      usablePlatforms: [],
    });

    expect(tabs.map((tab) => [tab.key, tab.label])).toEqual([
      ["kugou", "KG"],
      ["platform:kugou", "NX"],
    ]);
  });

  it("候选名全被占用时追加序号而不是留空", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [
        readyPlugin("p1", "咪咕音源", {
          mg: source("咪咕音乐", ["musicSearch"]),
          xmg: source("咪咕音乐", ["musicSearch"]),
        }),
      ],
      onlineAvailable: false,
      usablePlatforms: [],
    });

    expect(tabs.map((tab) => tab.label)).toEqual(["WY", "MG", "MG2"]);
    expect(new Set(tabs.map((tab) => tab.label)).size).toBe(tabs.length);
  });

  it("assignLabels 跳过已占用的候选，全部占用时补序号", () => {
    expect(assignLabels([["NCM", "WYX"], ["NCM"]], ["NCM"])).toEqual(["WYX", "NCM2"]);
    expect(assignLabels([[""], []])).toEqual(["?", "?2"]);
  });
});

describe("插件状态兜底", () => {
  it("禁用插件的音源保留在选择器里并说明原因", () => {
    const disabled: PluginInfo = {
      ...readyPlugin("p1", "六音音源", {}),
      enabled: false,
      status: { state: "disabled" },
    };
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [disabled],
      knownSources: { p1: { kw: source("酷我音乐", ["musicSearch"]) } },
      onlineAvailable: true,
      usablePlatforms: ["netease"],
    });

    expect(tabs.map((tab) => tab.key)).toEqual(["netease", "plugin:kw"]);
    expect(tabs[1]).toMatchObject({ usable: false, reason: "disabled" });
  });

  it("旧链接指向已卸载音源时保留占位 tab 并选中它", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab],
      plugins: [],
      selection: { pluginId: "gone", source: "mg" },
      onlineAvailable: true,
      usablePlatforms: ["netease"],
    });

    expect(tabs.map((tab) => tab.key)).toEqual(["netease", "plugin:mg"]);
    expect(tabs[1]).toMatchObject({ usable: false, reason: "unloaded", label: "MG" });
    expect(resolveSelectionKey(tabs, { pluginId: "gone", source: "mg", platform: "netease" })).toBe(
      "plugin:mg",
    );
  });

  it("旧链接只写了 source 时也能命中聚合后的平台", () => {
    const tabs = buildPlatformTabs({
      builtin: [qqTab],
      plugins: [readyPlugin("p1", "幻音音源", { wy: source("网易云音乐", ["musicSearch"]) })],
      selection: { pluginId: "p1", source: "netease" },
      onlineAvailable: true,
      usablePlatforms: ALL_PLATFORMS,
    });

    expect(
      resolveSelectionKey(tabs, { pluginId: "p1", source: "netease", platform: "qqmusic" }),
    ).toBe("platform:netease");
  });
});

describe("选中平台解析", () => {
  it("没有插件后仍退回内置平台，全部失效时退回首个 tab", () => {
    const tabs = buildPlatformTabs({
      builtin: [neteaseTab, qqTab],
      plugins: [],
      onlineAvailable: true,
      usablePlatforms: ALL_PLATFORMS,
    });

    expect(resolveSelectionKey(tabs, { source: "kw", platform: "qqmusic" })).toBe("qqmusic");
    expect(resolveSelectionKey([], { platform: "netease" })).toBe("");
  });

  it("只保留插件声明过的音源 key 到平台的映射", () => {
    expect(platformOfSource(" WY ")).toBe("netease");
    expect(platformOfSource("netease")).toBe("netease");
    expect(platformOfSource("kw")).toBeUndefined();
    expect(pluginTabKey("kW")).toBe("plugin:kw");
  });
});
