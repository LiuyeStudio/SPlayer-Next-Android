import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { createPinia } from "pinia";
import persistedState from "pinia-plugin-persistedstate";
import { createI18n } from "vue-i18n";
import { defineComponent, h } from "vue";
import PlayerControls from "./PlayerControls.vue";

vi.mock("@/stores/settings", async () => {
  const { defineStore } = await import("pinia");
  return {
    useSettingsStore: defineStore("settings", {
      state: () => ({
        appearance: { showQualitySwitch: false },
        isDesktopLyricOpen: false,
        lyric: {
          fontSize: 48,
          lyricSourcePreference: "auto",
          lyricSourceOrder: [],
          lyricFormatOrder: [],
          smartPreferOnline: false,
          preferPluginLyric: false,
          detectBackgroundLyrics: false,
        },
        system: {
          desktopLyric: {},
          lyric: { enableOnlineTTMLLyric: true },
          localLyric: { enableLocalLyricOverride: true, repoDirs: [] },
        },
      }),
    }),
  };
});

vi.mock("@/core/player", () => ({
  prevTrack: vi.fn(),
  nextTrack: vi.fn(),
  togglePlay: vi.fn(),
  cyclePlayMode: vi.fn(),
  dislikeFmTrack: vi.fn(),
  exitHeartMode: vi.fn(),
}));

/** 记录 size 的按钮桩，用来读取控制键的实际像素尺寸 */
const ButtonStub = defineComponent({
  name: "SButton",
  props: { size: { type: [Number, String], default: undefined } },
  setup:
    (props, { slots }) =>
    () =>
      h("button", { "data-size": String(props.size) }, slots.icon?.()),
});

/**
 * 挂载控制组件并收集各按钮尺寸
 * @param props - 传给 PlayerControls 的属性
 * @returns 按渲染顺序排列的尺寸（数值）
 */
const mountSizes = (props: Record<string, unknown> = {}): number[] => {
  const wrapper = mount(PlayerControls, {
    props: { showMode: false, ...props },
    global: {
      components: { SButton: ButtonStub },
      plugins: [
        createPinia().use(persistedState),
        createI18n({ legacy: false, locale: "zh-CN", missingWarn: false, fallbackWarn: false }),
      ],
    },
  });
  const sizes = wrapper.findAllComponents(ButtonStub).map((button) => Number(button.props("size")));
  wrapper.unmount();
  return sizes;
};

describe("控制键尺寸", () => {
  it("默认尺寸保持 38 / 44 / 38，桌面与底部栏用法不受影响", () => {
    expect(mountSizes()).toEqual([38, 44, 38]);
  });

  it("紧凑模式保持 32 / 44 / 32", () => {
    expect(mountSizes({ compact: true })).toEqual([32, 44, 32]);
  });

  it("放大模式给到 48 / 56 / 48，供全屏播放页控制行使用", () => {
    expect(mountSizes({ large: true })).toEqual([48, 56, 48]);
  });

  it("放大模式两侧等宽，播放键因此落在组件几何中心", () => {
    const [prev, play, next] = mountSizes({ large: true });
    expect(prev).toBe(next);
    expect(play).toBeGreaterThan(prev as number);
  });
});
