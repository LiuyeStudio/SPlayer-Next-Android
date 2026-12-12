import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import persistedState from "pinia-plugin-persistedstate";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { useStatusStore } from "@/stores/status";
import { INTERLUDE_TEXT } from "@/utils/lyric/interlude";
import MobileCoverPage from "./MobileCoverPage.vue";

vi.mock("@/utils/navigate", () => ({ navigateToArtist: vi.fn() }));
vi.mock("@/services/playerTransition", () => ({ setPlayerExpanded: vi.fn() }));

/** 设置 store 初始化会订阅歌词窗口配置，这里给出最小可用的 API 外壳 */
const mockWindowApi = {
  desktopLyric: { onConfigChange: vi.fn(() => () => {}) },
  taskbarLyric: { onConfigChange: vi.fn(() => () => {}) },
  dynamicIsland: { onConfigChange: vi.fn(() => () => {}) },
  nowPlaying: {
    update: vi.fn().mockResolvedValue(undefined),
    updatePlaybackState: vi.fn().mockResolvedValue(undefined),
    updateLyricLine: vi.fn().mockResolvedValue(undefined),
  },
  window: {
    onDesktopLyricVisibilityChange: vi.fn(() => () => {}),
    onDynamicIslandVisibilityChange: vi.fn(() => () => {}),
    onTaskbarLyricVisibilityChange: vi.fn(() => () => {}),
    isDesktopLyricOpen: vi.fn().mockResolvedValue(false),
    isDynamicIslandOpen: vi.fn().mockResolvedValue(false),
    isTaskbarLyricOpen: vi.fn().mockResolvedValue(false),
  },
};

/**
 * 挂载封面页；封面与跑马灯换成占位，只关心歌词区与居中版式
 * @returns 组件包装器
 */
const mountPage = (): VueWrapper => {
  const pinia = createPinia().use(persistedState);
  setActivePinia(pinia);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:pathMatch(.*)*", component: { template: "<div />" } }],
  });
  return mount(MobileCoverPage, {
    global: {
      plugins: [
        pinia,
        router,
        createI18n({ legacy: false, locale: "zh-CN", missingWarn: false, fallbackWarn: false }),
      ],
      stubs: { PlayerCover: true, SMarquee: true },
    },
  });
};

/** 歌词预览按钮，收起时高度归零并标记 aria-hidden */
const lyricBox = (wrapper: VueWrapper) => wrapper.get("button");
/** 承载封面与信息区的纵向容器，居中时带 justify-center */
const contentBox = (wrapper: VueWrapper) => wrapper.get(".flex.min-h-0.flex-1");

describe("手机播放页自动居中封面", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // @ts-expect-error 测试用的最小 API 外壳
    window.api = mockWindowApi;
  });

  it("无歌词时收起歌词区并让整列居中", async () => {
    const wrapper = mountPage();
    try {
      const settings = useSettingsStore();
      settings.player.autoCenterCover = true;
      useMediaStore().resetLyricState();
      await flushPromises();

      const box = lyricBox(wrapper);
      expect(box.attributes("aria-hidden")).toBe("false");
      expect(box.attributes("style")).not.toContain("height: 0px");

      useMediaStore().setLyric(null, null);
      await flushPromises();

      expect(lyricBox(wrapper).attributes("aria-hidden")).toBe("true");
      expect(lyricBox(wrapper).attributes("style")).toContain("height: 0px");
      expect(lyricBox(wrapper).classes()).toContain("pointer-events-none");
      expect(contentBox(wrapper).classes()).toContain("justify-center");
    } finally {
      wrapper.unmount();
    }
  });

  it("有歌词时恢复原来的排布", async () => {
    const wrapper = mountPage();
    try {
      const settings = useSettingsStore();
      settings.player.autoCenterCover = true;
      useMediaStore().setLyric(
        { source: "embedded", format: "lrc" },
        { content: "[00:00.50]第一句\n[00:03.00]第二句" },
      );
      await flushPromises();

      expect(lyricBox(wrapper).attributes("aria-hidden")).toBe("false");
      expect(lyricBox(wrapper).attributes("style")).not.toContain("height: 0px");
      expect(contentBox(wrapper).classes()).not.toContain("justify-center");
    } finally {
      wrapper.unmount();
    }
  });

  it("关闭设置后即使没有歌词也保持原样", async () => {
    const wrapper = mountPage();
    try {
      const settings = useSettingsStore();
      settings.player.autoCenterCover = false;
      useMediaStore().setLyric(null, null);
      await flushPromises();

      expect(lyricBox(wrapper).attributes("aria-hidden")).toBe("false");
      expect(lyricBox(wrapper).attributes("style")).not.toContain("height: 0px");
      expect(contentBox(wrapper).classes()).not.toContain("justify-center");
    } finally {
      wrapper.unmount();
    }
  });

  it("切歌瞬间歌词仍在加载时不收起，等结果落地再判定", async () => {
    const wrapper = mountPage();
    try {
      const settings = useSettingsStore();
      settings.player.autoCenterCover = true;
      const media = useMediaStore();
      media.setLyric(null, null);
      await flushPromises();
      expect(lyricBox(wrapper).attributes("aria-hidden")).toBe("true");

      // 换曲：歌词被清空且进入加载中，此时不能先居中再跳回
      media.resetLyricState();
      await flushPromises();
      expect(lyricBox(wrapper).attributes("aria-hidden")).toBe("false");
      expect(contentBox(wrapper).classes()).not.toContain("justify-center");

      media.setLyric(null, null);
      await flushPromises();
      expect(lyricBox(wrapper).attributes("aria-hidden")).toBe("true");
    } finally {
      wrapper.unmount();
    }
  });
});

/**
 * 取歌词区三行文本
 * @param wrapper - 已挂载的封面页
 * @returns 按显示顺序排列的行文本，等待点行返回它对外声明的等待文本
 */
const lyricTexts = (wrapper: VueWrapper): string[] =>
  lyricBox(wrapper)
    .findAll("span")
    .map((span) => span.attributes("aria-label") ?? span.text());

describe("手机播放页歌词预览的间奏等待点", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // @ts-expect-error 测试用的最小 API 外壳
    window.api = mockWindowApi;
  });

  it("空白行撑开的间奏里中间行显示等待点，上下是空档前后两句", async () => {
    const wrapper = mountPage();
    try {
      useMediaStore().setLyric(
        { source: "embedded", format: "lrc" },
        { content: "[00:10.00]上一句\n[00:12.00]\n[00:20.00]下一句" },
      );
      await flushPromises();

      useStatusStore().position = 15000;
      await flushPromises();

      expect(lyricTexts(wrapper)).toEqual(["上一句", INTERLUDE_TEXT, "下一句"]);
    } finally {
      wrapper.unmount();
    }
  });

  it("没有空白行、只是相邻两句之间有空档时同样显示等待点", async () => {
    const wrapper = mountPage();
    try {
      // 普通 LRC 会把上一句的结束时间撑到下一句开头，这里靠逐字时间戳留出真实空档
      useMediaStore().setLyric(
        { source: "embedded", format: "lrc" },
        { content: "[00:10.00]<00:10.00>上一句<00:12.00>\n[00:20.00]下一句" },
      );
      await flushPromises();

      useStatusStore().position = 15000;
      await flushPromises();

      expect(lyricTexts(wrapper)).toEqual(["上一句", INTERLUDE_TEXT, "下一句"]);
    } finally {
      wrapper.unmount();
    }
  });

  it("上一句还没唱完时不提前出等待点", async () => {
    const wrapper = mountPage();
    try {
      useMediaStore().setLyric(
        { source: "embedded", format: "lrc" },
        { content: "[00:10.00]<00:10.00>上一句<00:12.00>\n[00:20.00]下一句" },
      );
      await flushPromises();

      useStatusStore().position = 11000;
      await flushPromises();

      expect(lyricTexts(wrapper)).toEqual(["", "上一句", "下一句"]);
    } finally {
      wrapper.unmount();
    }
  });

  it("首句开口之前的前奏同样渲染等待点", async () => {
    const wrapper = mountPage();
    try {
      useMediaStore().setLyric(
        { source: "embedded", format: "lrc" },
        { content: "[00:12.00]第一句\n[00:20.00]第二句" },
      );
      await flushPromises();

      useStatusStore().position = 3000;
      await flushPromises();

      expect(lyricTexts(wrapper)).toEqual(["", INTERLUDE_TEXT, "第一句"]);
      expect(lyricBox(wrapper).findAll("i.s-wait-dot")).toHaveLength(3);
    } finally {
      wrapper.unmount();
    }
  });

  it("等待点用圆形的点元素渲染，尺寸随字号放大", async () => {
    const wrapper = mountPage();
    try {
      useMediaStore().setLyric(
        { source: "embedded", format: "lrc" },
        { content: "[00:10.00]<00:10.00>上一句<00:12.00>\n[00:20.00]下一句" },
      );
      await flushPromises();

      useStatusStore().position = 15000;
      await flushPromises();

      const dots = lyricBox(wrapper).findAll("i.s-wait-dot");
      expect(dots).toHaveLength(3);
      const width = Number.parseFloat((dots[0].element as HTMLElement).style.width);
      expect(width).toBeGreaterThanOrEqual(8);
      expect(dots[0].classes()).toContain("rounded-full");
    } finally {
      wrapper.unmount();
    }
  });
});
