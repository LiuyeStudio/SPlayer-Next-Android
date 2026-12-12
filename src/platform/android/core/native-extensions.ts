import { storePlugin } from "../plugins/store";

/**
 * store 插件的可选系统扩展
 *
 * 冻结的插件契约只覆盖偏好与文件系统，系统级动作（打开设置页、重启 Activity、
 * 读取字体、冷启动 Intent 队列）由原生侧按需追加同名方法，缺失时上层必须降级
 */
export interface SplayerStoreExtensions {
  /** 打开系统的应用设置页，ok 表示系统页面是否真的被拉起 */
  openAppSettings?: () => Promise<{ ok: boolean }>;
  /** 读取系统字体族列表 */
  listFonts?: () => Promise<{ fonts: string[] }>;
  /** 重启当前 Activity */
  relaunch?: () => Promise<void>;
  /** 读取系统架构与版本 */
  getSystemInfo?: () => Promise<{ arch: string; release: string }>;
  /** 取出并清空冷启动音频 Intent 队列 */
  consumePendingAudioFiles?: () => Promise<{ paths: string[] }>;
  /** 取出并清空冷启动协议 URL */
  consumePendingProtocolUrl?: () => Promise<{ url: string | null }>;
  /** 查询通知权限是否可用 */
  checkNotificationPermission?: () => Promise<{ granted: boolean }>;
  /** 申请通知权限，弹框结束后返回最新状态 */
  requestNotificationPermission?: () => Promise<{ granted: boolean }>;
}

/** 可选扩展的调用结果 */
export interface ExtensionResult<T> {
  /** 原生侧是否成功执行 */
  ok: boolean;
  /** 成功时的返回值 */
  value?: T;
}

/** store 插件的扩展视图，方法均可能不存在 */
export const storeExtensions = storePlugin as unknown as SplayerStoreExtensions;

/**
 * 调用 store 插件的可选扩展
 *
 * Capacitor 代理对任何方法名都会返回函数，存在性判断无法区分「已实现」与
 * 「未实现」，只能在调用失败时降级，因此返回带 `ok` 的结果而不是裸值
 * @param name - 扩展方法名
 * @returns 执行结果
 */
export const callStoreExtension = async <T>(
  name: keyof SplayerStoreExtensions,
): Promise<ExtensionResult<T>> => {
  const method = storeExtensions[name] as unknown as (() => Promise<T>) | undefined;
  if (typeof method !== "function") return { ok: false };
  try {
    return { ok: true, value: await method() };
  } catch (error) {
    console.warn(`[android] store 扩展 ${name} 不可用`, error);
    return { ok: false };
  }
};
