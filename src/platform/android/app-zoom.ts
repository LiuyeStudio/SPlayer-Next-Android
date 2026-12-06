import { detectPlatform } from "@/platform/detect";

/** 默认界面缩放百分比 */
export const DEFAULT_UI_ZOOM = 100;

/**
 * 把缩放百分比应用到页面，桌面由主进程处理窗口缩放，这里只处理移动端
 * @param value - 缩放百分比
 */
export const applyUiZoom = (value: number): void => {
  if (detectPlatform() !== "android") return;
  const safeValue = Number.isFinite(value) && value > 0 ? value : DEFAULT_UI_ZOOM;
  document.documentElement.style.zoom = `${safeValue / 100}`;
};

/**
 * 读取已保存的界面缩放并应用，应用启动时调用
 * @returns 当前缩放百分比
 */
export const applyStoredUiZoom = async (): Promise<number> => {
  const saved = await window.api.config.get("system.uiZoom").catch(() => undefined);
  const value = typeof saved === "number" && saved > 0 ? saved : DEFAULT_UI_ZOOM;
  applyUiZoom(value);
  return value;
};
