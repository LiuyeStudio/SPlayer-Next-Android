/** 应用运行平台 */
export type AppPlatform = "desktop" | "android";

/**
 * 判定当前运行平台
 * @returns 桌面或 Android
 */
export const detectPlatform = (): AppPlatform =>
  /Android/i.test(navigator.userAgent) ? "android" : "desktop";
