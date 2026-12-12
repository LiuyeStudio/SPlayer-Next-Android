import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import MobilePager from "./MobilePager.vue";

/**
 * 构造模拟触摸的指针事件
 * @param type - 事件类型
 * @param x - 触点横坐标（像素）
 * @param y - 触点纵坐标（像素）
 * @returns 可直接派发到分页容器子元素的指针事件
 */
const makePointerEvent = (type: string, x: number, y: number): PointerEvent =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: "touch",
    clientX: x,
    clientY: y,
  });

/**
 * 挂载分页容器并返回轨道元素
 * @param index - 初始分页下标
 * @param extraProps - 额外属性，例如锁定翻页
 * @returns 组件包装器与承载 translateX 的轨道元素
 */
const mountPager = (index: number, extraProps: Record<string, unknown> = {}) => {
  const wrapper = mount(MobilePager, {
    props: { index, ...extraProps },
    slots: {
      cover: "<div class='cover-page'>封面</div>",
      lyric: "<div class='lyric-page'>歌词</div>",
    },
  });
  const track = (wrapper.element as HTMLElement).firstElementChild as HTMLElement;
  return { wrapper, track };
};

/**
 * 读取轨道当前的横向位移
 * @param track - 承载 translateX 的轨道元素
 * @returns 轨道内联 style
 */
const trackStyle = (track: HTMLElement): string => track.getAttribute("style") ?? "";

describe("手机播放页分页手势", () => {
  afterEach(() => vi.restoreAllMocks());

  it("竖向拖动不接管手势，轨道不产生横向位移", async () => {
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => undefined);
    const { wrapper, track } = mountPager(1);
    try {
      const page = wrapper.get(".lyric-page").element;
      page.dispatchEvent(makePointerEvent("pointerdown", 100, 100));
      page.dispatchEvent(makePointerEvent("pointermove", 105, 110));
      page.dispatchEvent(makePointerEvent("pointermove", 120, 200));
      expect(trackStyle(track)).toContain("+ 0px");
      page.dispatchEvent(makePointerEvent("pointerup", 120, 200));
      await flushPromises();
      expect(wrapper.emitted("update:index")).toBeUndefined();
      expect(trackStyle(track)).not.toContain("none");
    } finally {
      wrapper.unmount();
    }
  });

  it("起手横向抖动后转为竖向拖动，仍不接管手势", async () => {
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => undefined);
    const { wrapper, track } = mountPager(1);
    try {
      const page = wrapper.get(".lyric-page").element;
      page.dispatchEvent(makePointerEvent("pointerdown", 100, 100));
      page.dispatchEvent(makePointerEvent("pointermove", 112, 103));
      expect(trackStyle(track)).toContain("+ 0px");
      page.dispatchEvent(makePointerEvent("pointermove", 118, 150));
      expect(trackStyle(track)).toContain("+ 0px");
      page.dispatchEvent(makePointerEvent("pointerup", 118, 150));
      await flushPromises();
      expect(wrapper.emitted("update:index")).toBeUndefined();
    } finally {
      wrapper.unmount();
    }
  });

  it("真正的横滑在两次横向移动后锁定并翻页", async () => {
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => undefined);
    const { wrapper, track } = mountPager(1);
    try {
      const page = wrapper.get(".lyric-page").element;
      page.dispatchEvent(makePointerEvent("pointerdown", 100, 100));
      page.dispatchEvent(makePointerEvent("pointermove", 130, 100));
      await nextTick();
      expect(trackStyle(track)).toContain("+ 0px");
      page.dispatchEvent(makePointerEvent("pointermove", 240, 102));
      await nextTick();
      expect(trackStyle(track)).toContain("+ 140px");
      page.dispatchEvent(makePointerEvent("pointerup", 240, 102));
      await nextTick();
      await flushPromises();
      expect(wrapper.emitted("update:index")?.[0]).toEqual([0]);
      expect(trackStyle(track)).toContain("+ 0px");
      expect(trackStyle(track)).not.toContain("none");
    } finally {
      wrapper.unmount();
    }
  });

  it("歌词区收起后锁定翻页，横滑也不切页", async () => {
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => undefined);
    const { wrapper, track } = mountPager(0, { canFlip: false });
    try {
      const page = wrapper.get(".cover-page").element;
      page.dispatchEvent(makePointerEvent("pointerdown", 100, 100));
      page.dispatchEvent(makePointerEvent("pointermove", 20, 100));
      page.dispatchEvent(makePointerEvent("pointermove", -60, 100));
      expect(trackStyle(track)).toContain("+ 0px");
      page.dispatchEvent(makePointerEvent("pointerup", -60, 100));
      await flushPromises();
      expect(wrapper.emitted("update:index")).toBeUndefined();
      expect(trackStyle(track)).not.toContain("none");
    } finally {
      wrapper.unmount();
    }
  });
});
