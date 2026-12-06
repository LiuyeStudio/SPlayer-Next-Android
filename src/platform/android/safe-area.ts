import { storePlugin } from "./plugins/store";

/** 状态栏兜底高度（dp），原生取值异常时至少留出这么多，避免内容顶到状态栏下 */
const MIN_TOP_INSET = 24;

/**
 * 把原生系统栏安全区写入 CSS 变量
 *
 * Android WebView 的 env(safe-area-inset-*) 多数机型恒为 0，
 * 启动时先同步取一次真实值，页面里所有安全区统一读 --safe-top / --safe-bottom；
 * 原生的窗口插入回调仍会覆盖写入，两者取值一致
 * @returns 写入完成后的 promise，供启动流程等待，避免首帧仍按 0 排版
 */
export const applyNativeSafeArea = async (): Promise<void> => {
  try {
    const insets = await storePlugin.getInsets();
    const top = insets?.top && insets.top > 0 ? insets.top : MIN_TOP_INSET;
    writeSafeArea(top, insets?.bottom ?? 0);
  } catch (error) {
    console.warn("[android] 读取系统栏安全区失败", error);
    writeSafeArea(MIN_TOP_INSET, 0);
  }
};

/**
 * 把安全区数值写入根元素 CSS 变量
 * @param top - 状态栏高度，单位 dp
 * @param bottom - 导航栏高度，单位 dp
 */
const writeSafeArea = (top: number, bottom: number): void => {
  const root = document.documentElement;
  if (top > 0) root.style.setProperty("--safe-top", `${top}px`);
  if (bottom > 0) root.style.setProperty("--safe-bottom", `${bottom}px`);
};

/**
 * 监听页面重新可见时刷新安全区
 *
 * 横竖屏切换、弹出输入法后系统栏高度可能变化，回到前台时补一次真实值
 */
export const watchSafeArea = (): void => {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void applyNativeSafeArea();
  });
};
