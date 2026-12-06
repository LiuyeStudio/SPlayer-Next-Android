import type { PluginListenerHandle } from "@capacitor/core";
import { registerPlugin } from "@capacitor/core";

/**
 * 注册原生插件代理
 * @param name - 插件名，须与 Kotlin `@CapacitorPlugin(name = ...)` 一致
 * @returns 带类型的方法代理
 */
export const registerNativePlugin = <T extends object>(name: string): T => registerPlugin<T>(name);

/** 原生事件订阅源 */
interface NativeEventSource {
  addListener: (
    eventName: string,
    listener: (payload: never) => void,
  ) => Promise<PluginListenerHandle>;
}

/**
 * 订阅原生事件并返回同步退订函数
 * @param source - 插件代理
 * @param eventName - 事件名
 * @param handler - 事件处理
 * @returns 退订函数，可在订阅完成前安全调用
 */
export const subscribeNativeEvent = <T>(
  source: NativeEventSource,
  eventName: string,
  handler: (payload: T) => void,
): (() => void) => {
  let handle: PluginListenerHandle | undefined;
  let disposed = false;
  void source
    .addListener(eventName, handler as (payload: never) => void)
    .then((registered) => {
      if (disposed) void registered.remove();
      else handle = registered;
    })
    .catch((error: unknown) => {
      console.warn(`[android] 订阅 ${eventName} 失败`, error);
    });
  return () => {
    disposed = true;
    void handle?.remove();
  };
};
