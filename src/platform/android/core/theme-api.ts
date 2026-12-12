import type { ThemeApi } from "../types";
import { clearBackgroundImages, pickBackgroundImage } from "./background-image";

/**
 * 创建主题分组实现
 *
 * 背景图经系统相册选择后压缩为 data URL，交给主题 store 持久化
 * @returns 主题 API
 */
export const createThemeApi = (): ThemeApi => ({
  pickBackgroundImage,
  clearBackgroundImages,
});
