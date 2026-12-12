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

/** 等待双帧 rAF 复位过渡 */
const waitFrames = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

describe("SToast 定位过渡", () => {
  it("全屏播放展开/收起时提示条位置瞬变，不产生 bottom 过渡", async () => {
    const status = useStatusStore();
    const wrapper = mount(SToast, { global: { stubs: { teleport: true } } });
    const inlineStyle = (): string => wrapper.find(".fixed").attributes("style") ?? "";

    expect(inlineStyle()).not.toContain("transition");

    status.isPlayerExpanded = true;
    await nextTick();
    expect(inlineStyle()).toContain("transition: none");

    await waitFrames();
    expect(inlineStyle()).not.toContain("transition");

    status.isPlayerExpanded = false;
    await nextTick();
    expect(inlineStyle()).toContain("transition: none");
  });
});
