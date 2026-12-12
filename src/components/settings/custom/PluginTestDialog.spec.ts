import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import type { PluginInfo } from "@shared/types/plugin";
import zhCN from "@/i18n/locales/zh-CN.json";
import PluginTestDialog from "./PluginTestDialog.vue";

/** 对话框外壳占位，只透出正文插槽 */
const SDialogStub = {
  props: { open: Boolean, title: String, description: String, width: String },
  template: `<section><slot /></section>`,
};

/** 标签占位，透出文字用于断言 */
const STagStub = { template: `<span class="tag"><slot /></span>` };

/** 按钮占位 */
const SButtonStub = { template: `<button><slot /></button>` };

/**
 * 造一个声明了三个音源的插件：一个能搜到、一个搜索报错、一个不声明搜索
 * @returns 插件信息
 */
const pluginInfo = (): PluginInfo => ({
  manifest: {
    id: "demo-plugin",
    name: "示例音源插件",
    version: "1.0.0",
    grant: [],
    apiLevel: 1,
    hash: "demo",
    installedAt: 0,
    fileName: "demo.js",
  },
  enabled: true,
  kind: "source",
  status: {
    state: "ready",
    sources: {
      wy: { name: "网易云", actions: ["musicSearch", "musicUrl"], qualities: ["lossless", "hq"] },
      tx: { name: "QQ 音乐", actions: ["musicSearch"] },
      kg: { name: "酷狗", actions: ["musicUrl"] },
    },
  },
});

const mountDialog = () => {
  const i18n = createI18n({ legacy: false, locale: "zh-CN", messages: { "zh-CN": zhCN } });
  return mount(PluginTestDialog, {
    props: { open: true, info: pluginInfo() },
    global: {
      plugins: [i18n],
      stubs: {
        SDialog: SDialogStub,
        STag: STagStub,
        SButton: SButtonStub,
        SLoading: true,
        IconMaterialSymbolsCheckCircleRounded: true,
        IconMaterialSymbolsCancelRounded: true,
        IconLucideMinus: true,
      },
    },
  });
};

describe("PluginTestDialog", () => {
  const search = vi.fn();

  beforeEach(() => {
    search.mockImplementation((args: { source: string }) =>
      args.source === "wy"
        ? Promise.resolve({ items: [{ title: "晴天" }], total: 1, hasMore: false })
        : Promise.reject(new Error("HTTP 403")),
    );
    Object.defineProperty(window, "api", {
      value: { plugins: { search } },
      configurable: true,
      writable: true,
    });
  });

  it("逐平台成卡，标出是否支持搜索，不再罗列能力标签", async () => {
    const wrapper = mountDialog();
    await flushPromises();

    const text = wrapper.text();
    expect(text).toContain("网易云");
    expect(text).toContain("QQ 音乐");
    expect(text).toContain("酷狗");
    expect(text).toContain("支持搜索");
    expect(text).toContain("不支持搜索");
    expect(text).toContain("未声明搜索能力");
    expect(text).not.toContain("直链");
  });

  it("每个平台各自计时，只对声明搜索的音源发请求", async () => {
    const wrapper = mountDialog();
    await flushPromises();

    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls.map(([args]) => (args as { source: string }).source).sort()).toEqual([
      "tx",
      "wy",
    ]);
    const text = wrapper.text();
    expect(text).toContain(" ms");
    expect(text).toContain("音质");
    expect(text).toContain("延时");
    expect(text).toContain("无损 · 高品质");
  });

  it("没有声明音质的平台给占位横线", async () => {
    const wrapper = mountDialog();
    await flushPromises();

    expect(wrapper.text()).toContain("—");
  });

  it("失败的行展示真实原因", async () => {
    const wrapper = mountDialog();
    await flushPromises();

    expect(wrapper.text()).toContain("HTTP 403");
  });
});
