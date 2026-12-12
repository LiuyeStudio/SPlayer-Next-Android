import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LyricLine } from "lyric-kit";

import { nextTick } from "vue";
import { useSettingsStore } from "@/stores/settings";
import DefaultLyrics from "./DefaultLyrics.vue";
import Lyrics from "./index.vue";

vi.mock("@/stores/settings", async () => {
  const { reactive } = await import("vue");
  const settings = reactive({
    lyric: {
      engine: "physics",
      alignment: "auto",
      springMass: 0.9,
      springDamping: 15,
      springStiffness: 90,
    },
  });
  return { useSettingsStore: () => settings };
});

const lyricGlobals = {
  stubs: { AMLLLyrics: true, LyricCredit: true },
};

/**
 * 构造歌词行夹具
 * @param word - 歌词文本
 * @param startTime - 行起始时间（毫秒）
 * @param endTime - 行结束时间（毫秒）
 * @returns 可用于挂载的歌词行
 */
const makeLine = (word: string, startTime = 1000, endTime = 2000): LyricLine => ({
  startTime,
  endTime,
  words: [{ word, startTime, endTime }],
  translatedLyric: "译文",
  romanLyric: "",
  isBG: false,
  isDuet: false,
});

/**
 * 构造间奏空行夹具
 * @param startTime - 行起始时间（毫秒）
 * @param endTime - 行结束时间（毫秒）
 * @returns 没有任何文字、仅保留时间跨度的歌词行
 */
const makeInterlude = (startTime: number, endTime: number): LyricLine => ({
  startTime,
  endTime,
  words: [],
  translatedLyric: "",
  romanLyric: "",
  isBG: false,
  isDuet: false,
});

/** 帧回调队列，用于手工驱动引擎的动画循环 */
const pendingFrames: FrameRequestCallback[] = [];

/**
 * 按时间戳依次执行已排队的帧回调
 * @param timestamps - 每帧对应的时间戳（毫秒）
 */
const runFrames = (timestamps: number[]): void => {
  for (const timestamp of timestamps) {
    for (const frame of pendingFrames.splice(0)) frame(timestamp);
  }
};

describe("默认歌词引擎间奏圆点", () => {
  beforeEach(() => {
    pendingFrames.length = 0;
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      pendingFrames.push(frame);
      return pendingFrames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => vi.unstubAllGlobals());

  it("间奏期间三颗圆点依次亮起，间奏结束后淡出", async () => {
    const wrapper = mount(DefaultLyrics, {
      props: {
        lyricLines: [
          makeLine("前句", 1000, 2000),
          makeInterlude(2000, 6000),
          makeLine("后句", 6000, 8000),
        ],
      },
      global: lyricGlobals,
    });
    try {
      await flushPromises();
      let stamp = 0;
      /**
       * 把播放时间推进到指定位置并驱动若干帧
       * @param timeMs - 目标播放时间（毫秒）
       */
      const advanceTo = (timeMs: number): void => {
        wrapper.vm.setCurrentTime(timeMs);
        for (let index = 0; index < 5; index++) {
          stamp += 1;
          runFrames([stamp * 16]);
        }
      };
      const dots = wrapper.get(".lp-dots");
      advanceTo(1500);
      advanceTo(2100);
      expect(dots.attributes("style")).toContain("opacity: 0");
      advanceTo(2600);
      advanceTo(4200);
      expect(dots.findAll("span")).toHaveLength(3);
      expect(dots.attributes("style")).toContain("opacity: 1");
      advanceTo(6200);
      expect(dots.attributes("style")).toContain("opacity: 0");
    } finally {
      wrapper.unmount();
    }
  });
});

describe("默认歌词引擎配置同步", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    useSettingsStore().lyric.alignment = "auto";
  });

  afterEach(() => vi.unstubAllGlobals());

  it("应用歌词设置直接驱动默认引擎的水平对齐", async () => {
    const settings = useSettingsStore();
    const wrapper = mount(Lyrics, {
      props: { lyricLines: [makeLine("正文")] },
      global: lyricGlobals,
    });
    try {
      await flushPromises();
      const root = wrapper.get(".lp-root");
      expect(root.classes().filter((value) => value.startsWith("lp-align-"))).toEqual([]);
      settings.lyric.alignment = "center";
      await nextTick();
      expect(root.classes()).toContain("lp-align-center");
      settings.lyric.alignment = "right";
      await nextTick();
      expect(root.classes()).toContain("lp-align-right");
    } finally {
      wrapper.unmount();
    }
  });

  it("初始化和动态切换水平对齐保留原歌词 DOM，auto 恢复声部布局", async () => {
    const wrapper = mount(DefaultLyrics, {
      props: { lyricLines: [makeLine("正文")], alignment: "center" },
      global: lyricGlobals,
    });
    try {
      const original = wrapper.get(".lp-line").element;
      expect(wrapper.classes()).toContain("lp-align-center");
      for (const alignment of ["right", "left", "auto"] as const) {
        await wrapper.setProps({ alignment });
        expect(wrapper.get(".lp-line").element).toBe(original);
        const classes = wrapper.classes().filter((value) => value.startsWith("lp-align-"));
        expect(classes).toEqual(alignment === "auto" ? [] : [`lp-align-${alignment}`]);
      }
    } finally {
      wrapper.unmount();
    }
  });

  it("冻结时缓冲歌词更换，恢复后使用最新歌词和对齐配置", async () => {
    const wrapper = mount(DefaultLyrics, {
      props: { lyricLines: [makeLine("旧歌词")] },
      global: lyricGlobals,
    });
    try {
      wrapper.vm.freeze();
      await wrapper.setProps({ lyricLines: [makeLine("新歌词")], alignment: "right" });
      expect(wrapper.get(".lp-main").text()).toBe("旧歌词");
      wrapper.vm.resume();
      expect(wrapper.get(".lp-main").text()).toBe("新歌词");
      expect(wrapper.classes()).toContain("lp-align-right");
    } finally {
      wrapper.unmount();
    }
  });

  it("间奏空行不渲染成空白行，交给引擎的间奏圆点", async () => {
    const wrapper = mount(DefaultLyrics, {
      props: {
        lyricLines: [makeLine("前句", 1000, 2000), makeInterlude(2000, 6000), makeLine("后句")],
      },
      global: lyricGlobals,
    });
    try {
      await flushPromises();
      expect(wrapper.findAll(".lp-line")).toHaveLength(2);
      expect(wrapper.get(".lp-inner").findAll(".lp-main")).toHaveLength(2);
    } finally {
      wrapper.unmount();
    }
  });
});

describe("默认歌词引擎手动拖动", () => {
  beforeEach(() => {
    pendingFrames.length = 0;
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      pendingFrames.push(frame);
      return pendingFrames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => vi.unstubAllGlobals());

  /**
   * 构造只带触点纵坐标的触摸事件
   * @param type - 事件类型
   * @param clientY - 触点纵坐标（像素）
   * @returns 可直接派发到歌词容器的触摸事件
   */
  const makeTouchEvent = (type: string, clientY: number): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: [{ clientX: 0, clientY }] });
    return event;
  };

  it("拖动位移与手指 1:1 跟随，松手后立即停止", async () => {
    const wrapper = mount(DefaultLyrics, {
      props: {
        lyricLines: [
          makeLine("一", 1000, 2000),
          makeLine("二", 2000, 3000),
          makeLine("三", 3000, 4000),
        ],
      },
      global: lyricGlobals,
    });
    try {
      await flushPromises();
      let stamp = 0;
      /** 驱动引擎的一帧动画 */
      const frame = (): void => {
        stamp += 1;
        runFrames([stamp * 16]);
      };
      for (let index = 0; index < 3; index++) frame();

      /**
       * 读取指定歌词行当前写入的纵向位移
       * @param index - 歌词行下标
       * @returns 行内联 transform 的 translateY 分量（像素）
       */
      const lineY = (index: number): number => {
        const style = wrapper.findAll(".lp-line")[index].attributes("style") ?? "";
        const match = /translateY\((-?[\d.]+)px\)/.exec(style);
        return match ? Number(match[1]) : Number.NaN;
      };

      const container = wrapper.get(".lp-root").element;
      const before = lineY(1);
      container.dispatchEvent(makeTouchEvent("touchstart", 500));
      container.dispatchEvent(makeTouchEvent("touchmove", 400));
      frame();
      const dragged = lineY(1);
      expect(before - dragged).toBeCloseTo(100, 0);

      container.dispatchEvent(new Event("touchend", { bubbles: true }));
      for (let index = 0; index < 5; index++) frame();
      expect(lineY(1)).toBe(dragged);
    } finally {
      wrapper.unmount();
    }
  });
});
