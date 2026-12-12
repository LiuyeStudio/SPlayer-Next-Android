import { registerNativePlugin } from "../native";

/** 原生系统插件接口 */
interface SplayerSystemPlugin {
  /**
   * 交给系统浏览器打开 http(s) 外链
   * @param options - url 为目标地址
   */
  openExternal: (options: { url: string }) => Promise<void>;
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
