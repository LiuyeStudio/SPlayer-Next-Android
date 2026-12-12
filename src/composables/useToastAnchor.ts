/** 底部锚点种类：列表页的播放条，或全屏播放页的进度条 */
export type ToastAnchorKind = "bar" | "progress";

/**
 * 全局提示共用的底部锚点，布局组件测量后写入，提示组件只读
 *
 * 提示是挂在 body 上的单实例，看不到各页面底部有什么遮挡物，
 * 所以位置由这里统一承载，避免每个调用处各自算 offset
 */
const anchors = reactive<{ bar: number; progress: number | null }>({
  bar: 0,
  progress: null,
});

/**
 * 写入锚点让出的高度
 * @param kind - 锚点种类
 * @param gap - 锚点上沿到视口底部的像素值，null 表示该锚点当前不存在
 */
export const setToastAnchor = (kind: ToastAnchorKind, gap: number | null): void => {
  const value = gap === null ? null : Math.max(0, Math.round(gap));
  if (kind === "bar") anchors.bar = value ?? 0;
  else anchors.progress = value;
};

/**
 * 读取全局提示的底部锚点
 * @returns 提示组件与锚点组件共用的锚点对象
 */
export const useToastAnchors = () => anchors;

/**
 * 让元素参与全局提示定位
 *
 * 元素的上沿到视口底部的距离就是提示需要让开的高度，交给提示组件按场景取用，
 * 这样不依赖任何魔法数字，播放条换高度、进度条换布局都自动跟随
 * @param target - 需要提示避让的元素
 * @param kind - 锚点种类
 */
export const useToastAnchor = (target: Ref<HTMLElement | null>, kind: ToastAnchorKind): void => {
  const measure = (): void => {
    const el = target.value;
    if (!el) {
      setToastAnchor(kind, null);
      return;
    }
    const rect = el.getBoundingClientRect();
    // 隐藏（v-show 收起）时几何全为 0，滑动进出期间元素整体在视口外，
    // 这两种情况保留上一次的测量值，免得提示在动画中途跳到屏幕底部
    if (rect.width === 0 || rect.height === 0 || rect.top >= window.innerHeight) return;
    setToastAnchor(kind, window.innerHeight - rect.top);
  };

  watch(target, () => nextTick(measure), { immediate: true, flush: "post" });
  useResizeObserver(target, measure);
  useEventListener(window, "resize", measure);
  // 播放条与播放页都是滑动进出，位移结束后才有稳定的位置
  useEventListener(window, "transitionend", (event: TransitionEvent) => {
    const el = target.value;
    if (!el || !(event.target instanceof Node)) return;
    if (event.target === el || event.target.contains(el)) measure();
  });

  onScopeDispose(() => setToastAnchor(kind, null));
};
