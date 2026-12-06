import type { Ref } from "vue";

/** 判定键盘弹出的最小高度差，低于该值视为浏览器工具栏变化 */
const KEYBOARD_MIN_INSET = 80;

/**
 * 软键盘遮挡高度
 *
 * 用 visualViewport 与窗口高度的差值估算键盘占位，供页面容器留出底部空间，
 * 避免输入框或列表底部被键盘盖住
 * 桌面端 visualViewport 高度不随输入变化，inset 恒为 0，因此不影响现有布局
 * @returns inset - 键盘遮挡高度（px），isOpen - 键盘是否弹出
 */
export const useKeyboardInset = (): { inset: Ref<number>; isOpen: Ref<boolean> } => {
  const inset = ref(0);
  const isOpen = computed(() => inset.value > 0);
  let viewport: VisualViewport | null = null;

  /** 重新测量键盘高度 */
  const measure = (): void => {
    if (!viewport) return;
    const offset = Math.round(window.innerHeight - viewport.height - viewport.offsetTop);
    inset.value = offset > KEYBOARD_MIN_INSET ? offset : 0;
  };

  onMounted(() => {
    viewport = window.visualViewport;
    if (!viewport) return;
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    measure();
  });

  onBeforeUnmount(() => {
    if (!viewport) return;
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    viewport = null;
  });

  return { inset, isOpen };
};
