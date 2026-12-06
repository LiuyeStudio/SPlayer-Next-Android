import { describe, expect, it, vi } from "vitest";
import type { Router } from "vue-router";

/** 路由守卫收到的目标/来源地址，只保留判定用得到的字段 */
interface RouteLike {
  name?: string;
  query: Record<string, string>;
}

type Guard = (to: RouteLike, from: RouteLike) => void;

/** 每个用例重建模块，避免入口状态在用例之间串场 */
const loadModule = async () => {
  vi.resetModules();
  return import("./back-target");
};

/** 只实现 beforeEach 的路由替身，便于手动触发入口判定 */
const createRouterStub = (guards: Guard[]): Router =>
  ({ beforeEach: (guard: Guard) => guards.push(guard) }) as unknown as Router;

describe("resolveSettingsBack", () => {
  it("规则 A：从主设置点进子设置后返回到分类列表", async () => {
    const { resolveSettingsBack } = await loadModule();
    expect(
      resolveSettingsBack({ detailOpen: true, enteredDirectly: false, hasHistory: true }),
    ).toBe("categories");
  });

  it("规则 A：主设置进入的子设置即使有历史也不回退上一页", async () => {
    const { resolveSettingsBack } = await loadModule();
    expect(
      resolveSettingsBack({ detailOpen: true, enteredDirectly: false, hasHistory: false }),
    ).toBe("categories");
  });

  it("规则 B：直达分类进入时回退到进入设置前的界面", async () => {
    const { resolveSettingsBack } = await loadModule();
    expect(resolveSettingsBack({ detailOpen: true, enteredDirectly: true, hasHistory: true })).toBe(
      "history",
    );
  });

  it("规则 B：直达分类进入但没有历史时回首页", async () => {
    const { resolveSettingsBack } = await loadModule();
    expect(
      resolveSettingsBack({ detailOpen: true, enteredDirectly: true, hasHistory: false }),
    ).toBe("home");
  });

  it("分类列表页的返回离开设置", async () => {
    const { resolveSettingsBack } = await loadModule();
    expect(
      resolveSettingsBack({ detailOpen: false, enteredDirectly: false, hasHistory: true }),
    ).toBe("history");
    expect(
      resolveSettingsBack({ detailOpen: false, enteredDirectly: true, hasHistory: false }),
    ).toBe("home");
  });

  it("页内切换分类不算直达，返回仍回到分类列表", async () => {
    const { resolveSettingsBack, trackSettingsEntry, isSettingsEnteredDirectly } =
      await loadModule();
    const guards: Guard[] = [];
    trackSettingsEntry(createRouterStub(guards));

    guards[0]({ name: "settings", query: {} }, { name: "home", query: {} });
    // 同一页内换到另一个分类，入口方式保持不变
    guards[0](
      { name: "settings", query: { category: "player" } },
      { name: "settings", query: { category: "general" } },
    );

    const enteredDirectly = isSettingsEnteredDirectly({ category: "player" });
    expect(enteredDirectly).toBe(false);
    expect(resolveSettingsBack({ detailOpen: true, enteredDirectly, hasHistory: true })).toBe(
      "categories",
    );
  });
});

describe("trackSettingsEntry", () => {
  it("未记录入口方式时按地址参数判断", async () => {
    const { isSettingsEnteredDirectly } = await loadModule();
    expect(isSettingsEnteredDirectly({ category: "plugins" })).toBe(true);
    expect(isSettingsEnteredDirectly({ highlight: "pluginAutoUpdate" })).toBe(true);
    expect(isSettingsEnteredDirectly({})).toBe(false);
  });

  it("从播放页直达插件管理后返回离开设置", async () => {
    const { trackSettingsEntry, isSettingsEnteredDirectly, resolveSettingsBack } =
      await loadModule();
    const guards: Guard[] = [];
    trackSettingsEntry(createRouterStub(guards));

    guards[0]({ name: "settings", query: { category: "plugins" } }, { name: "home", query: {} });

    const enteredDirectly = isSettingsEnteredDirectly({ category: "plugins" });
    expect(enteredDirectly).toBe(true);
    expect(resolveSettingsBack({ detailOpen: true, enteredDirectly, hasHistory: true })).toBe(
      "history",
    );
  });

  it("经插件市场往返后入口方式不变", async () => {
    const { trackSettingsEntry, isSettingsEnteredDirectly } = await loadModule();
    const guards: Guard[] = [];
    trackSettingsEntry(createRouterStub(guards));

    guards[0]({ name: "settings", query: {} }, { name: "library", query: {} });
    guards[0](
      { name: "settings", query: { category: "plugins" } },
      { name: "settings", query: {} },
    );
    guards[0](
      { name: "plugin-market", query: {} },
      { name: "settings", query: { category: "plugins" } },
    );
    guards[0](
      { name: "settings", query: { category: "plugins" } },
      { name: "plugin-market", query: {} },
    );

    expect(isSettingsEnteredDirectly({ category: "plugins" })).toBe(false);
  });

  it("再次进入设置会重新记录入口方式", async () => {
    const { trackSettingsEntry, isSettingsEnteredDirectly } = await loadModule();
    const guards: Guard[] = [];
    trackSettingsEntry(createRouterStub(guards));

    guards[0]({ name: "settings", query: { category: "player" } }, { name: "library", query: {} });
    expect(isSettingsEnteredDirectly({ category: "player" })).toBe(true);

    guards[0]({ name: "settings", query: {} }, { name: "library", query: {} });
    expect(isSettingsEnteredDirectly({})).toBe(false);
  });
});
