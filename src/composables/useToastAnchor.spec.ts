import { beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { setToastAnchor, useToastAnchor, useToastAnchorOffset } from "./useToastAnchor";

const anchor = useToastAnchorOffset();

/** 视口高度直接取运行环境的默认值，避免在用例里写死 768 */
const VIEWPORT_HEIGHT = window.innerHeight;

/**
 * 固定元素的上沿与尺寸，让测量结果不依赖真实布局
 * @param el - 目标元素
 * @param top - 上沿坐标
 * @param height - 高度
 * @param width - 宽度
 */
const stubRect = (el: Element, top: number, height = 40, width = 300): void => {
  el.getBoundingClientRect = () =>
    ({
      top,
      height,
      width,
      bottom: top + height,
      left: 0,
      right: width,
      x: 0,
      y: top,
    }) as DOMRect;
};

/**
 * 挂载一个只带锚点的最小组件
 * @returns 挂载结果
 */
const mountAnchor = () =>
  mount(
    defineComponent({
      setup() {
        const target = ref<HTMLElement | null>(null);
        useToastAnchor(target);
        return { target };
      },
      render() {
        return h("div", { ref: "target" });
      },
    }),
  );

describe("提示锚点测量", () => {
  beforeEach(() => {
    setToastAnchor(0);
  });

  it("按元素上沿算出提示要让出的高度", () => {
    const wrapper = mountAnchor();
    stubRect(wrapper.element, VIEWPORT_HEIGHT - 120);
    window.dispatchEvent(new Event("resize"));
    expect(anchor.value).toBe(120);
    wrapper.unmount();
  });

  it("元素滑出视口或隐藏时保留上一次测量值", () => {
    const wrapper = mountAnchor();
    stubRect(wrapper.element, VIEWPORT_HEIGHT - 120);
    window.dispatchEvent(new Event("resize"));
    stubRect(wrapper.element, VIEWPORT_HEIGHT + 200);
    window.dispatchEvent(new Event("resize"));
    expect(anchor.value).toBe(120);
    stubRect(wrapper.element, VIEWPORT_HEIGHT - 120, 0, 0);
    window.dispatchEvent(new Event("resize"));
    expect(anchor.value).toBe(120);
    wrapper.unmount();
  });

  it("进度条卸载后保留最后一次测量值，提示不回落", () => {
    const wrapper = mountAnchor();
    stubRect(wrapper.element, VIEWPORT_HEIGHT - 140);
    window.dispatchEvent(new Event("resize"));
    expect(anchor.value).toBe(140);
    wrapper.unmount();
    expect(anchor.value).toBe(140);
  });
});
