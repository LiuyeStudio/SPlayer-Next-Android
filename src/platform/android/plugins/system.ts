import { registerNativePlugin } from "../native";

/** 原生相册选图结果 */
export interface PickedImage {
  /** 图片字节的 Base64 编码 */
  base64: string;
  /** 图片 MIME，由原生 contentResolver 读出 */
  mimeType: string;
}

/** 原生系统插件接口 */
interface SplayerSystemPlugin {
  /**
   * 交给系统浏览器打开 http(s) 外链
   * @param options - url 为目标地址
   */
  openExternal: (options: { url: string }) => Promise<void>;
  /**
   * 拉起系统相册选择一张图片
   * @returns 图片字节与 MIME，用户取消时为 undefined
   */
  pickImage: () => Promise<PickedImage | undefined>;
}

/** 原生系统插件代理 */
const systemPlugin = registerNativePlugin<SplayerSystemPlugin>("SplayerSystem");

/**
 * 交给系统浏览器打开外链
 *
 * 跳转由 Activity 发起并带 NEW_TASK，WebView 不参与导航，App 界面不会被外链替换
 * @param url - 已校验的 http(s) 地址
 * @returns 原生侧拉起外部应用后兑现，无可用应用时 reject
 */
export const openExternalNative = (url: string): Promise<void> =>
  systemPlugin.openExternal({ url });

/**
 * 拉起系统相册选择图片
 *
 * Android 13 及以上是系统照片选择器，12 及以下进相册，都不需要存储权限
 * @returns 选中图片的字节与 MIME，取消时为 null
 */
export const pickImageNative = async (): Promise<PickedImage | null> =>
  (await systemPlugin.pickImage()) ?? null;
