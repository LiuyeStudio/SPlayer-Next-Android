import type { ThemeApi } from "../types";
import { clearBackgroundImages, pickBackgroundImage } from "./background-image";

/**
 * 创建主题分组实现
 *
 * 背景图由 WebView 内隐藏的文件输入选择，压缩后以 data URL 交给主题 store
 * @returns 主题 API
 */
export const createThemeApi = (): ThemeApi => ({
  pickBackgroundImage,
  clearBackgroundImages,
});
