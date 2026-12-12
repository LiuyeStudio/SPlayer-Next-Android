/**
 * 全局提示要让开的底部高度，布局组件测量后写入，提示组件只读
 *
 * 提示是挂在 body 上的单实例，看不到页面底部有什么遮挡物，
 * 所以位置由这里统一承载，避免每个调用处各自算 offset
 */
const anchor = ref<number | null>(null);

/**
 * 写入提示让开的底部高度
 * @param gap - 进度条上沿到视口底部的像素值
 */
export const setToastAnchor = (gap: number): void => {
  anchor.value = Math.max(0, Math.round(gap));
};

/**
 * 读取提示让开的底部高度
 * @returns 锚点高度，null 表示还没有测量到进度条
 */
export const useToastAnchorOffset = () => anchor;

/**
 * 让元素参与全局提示定位
 *
 * 元素上沿到视口底部的距离就是提示要让开的高度。提示的位置不再区分列表页与播放页，
 * 所以元素卸载后保留最后一次测量值，免得收起播放页时提示跟着回落
 * @param target - 需要提示避让的元素
 */
export const useToastAnchor = (target: Ref<HTMLElement | null>): void => {
  const measure = (): void => {
    const el = target.value;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // 隐藏（v-show 收起）时几何全为 0，滑动进出期间元素整体在视口外，
    // 这两种情况保留上一次的测量值，免得提示在动画中途跳到屏幕底部
    if (rect.width === 0 || rect.height === 0 || rect.top >= window.innerHeight) return;
    setToastAnchor(window.innerHeight - rect.top);
  };

  watch(target, () => nextTick(measure), { immediate: true, flush: "post" });
  useResizeObserver(target, measure);
  useEventListener(window, "resize", measure);
  // 播放页是滑动进出，位移结束后才有稳定的位置
  useEventListener(window, "transitionend", (event: TransitionEvent) => {
    const el = target.value;
    if (!el || !(event.target instanceof Node)) return;
    if (event.target === el || event.target.contains(el)) measure();
  });
};
