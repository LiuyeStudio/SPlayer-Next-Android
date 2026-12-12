import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";

vi.mock("@/stores/status", async () => {
  const { reactive } = await import("vue");
  const state = reactive({ isPlayerExpanded: false });
  return { useStatusStore: () => state };
});

vi.mock("@/composables/useToast", async () => {
  const { ref } = await import("vue");
  return {
    useToast: () => ({ toasts: ref([]), remove: () => undefined }),
    setMaxToasts: () => undefined,
  };
});

import SToast from "./SToast.vue";
import { useStatusStore } from "@/stores/status";
import { setToastAnchor } from "@/composables/useToastAnchor";

/**
 * 读取提示容器的内联样式
 * @param wrapper - 挂载结果
 * @returns 内联样式文本
 */
const inlineStyle = (wrapper: ReturnType<typeof mount>): string =>
  wrapper.find(".fixed").attributes("style") ?? "";

describe("SToast 定位", () => {
  it("只跟着进度条锚点定位，与全屏展开状态无关", async () => {
    setToastAnchor(120);
    const status = useStatusStore();
    const wrapper = mount(SToast, { global: { stubs: { teleport: true } } });
    expect(inlineStyle(wrapper)).toContain("bottom: 130px");

    status.isPlayerExpanded = true;
    await nextTick();
    expect(inlineStyle(wrapper)).toContain("bottom: 130px");

    setToastAnchor(64);
    await nextTick();
    expect(inlineStyle(wrapper)).toContain("bottom: 74px");

    status.isPlayerExpanded = false;
    await nextTick();
    expect(inlineStyle(wrapper)).toContain("bottom: 74px");
  });

  it("不再为位置切换临时关闭过渡", () => {
    const wrapper = mount(SToast, { global: { stubs: { teleport: true } } });
    expect(inlineStyle(wrapper)).not.toContain("transition");
  });
});
