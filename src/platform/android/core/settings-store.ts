import { defaultSystemConfig } from "@shared/defaults/settings";
import type { SystemConfig } from "@shared/types/settings";
import { getByPath, setByPath } from "@shared/utils/path";
import { storePlugin } from "../plugins/store";
import { deepMerge } from "./deep-merge";
import { readJsonStorage, writeJsonStorage } from "./local-storage";

/** 本地配置键，内容与桌面 settings.json 等价 */
export const SETTINGS_STORAGE_KEY = "splayer:settings";
/** 原生偏好镜像键 */
const PREF_KEY = "splayer:settings";
/** 原生镜像防抖毫秒，与桌面配置写入节奏保持一致 */
const MIRROR_DEBOUNCE_MS = 200;

/** 内存中的完整配置，首次访问时才从 localStorage 装载 */
let config: SystemConfig | null = null;
/** 原生镜像防抖句柄 */
let mirrorTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 把当前配置镜像到原生偏好
 *
 * 只是为将来原生侧读取保留一份快照，失败不影响 WebView 内的配置语义
 */
const mirrorToNative = async (): Promise<void> => {
  try {
    await storePlugin.setPref({ key: PREF_KEY, value: JSON.stringify(loadConfig()) });
  } catch (error) {
    console.warn("[android] 配置镜像到原生偏好失败", error);
  }
};

/**
 * 安排一次防抖镜像
 */
const scheduleMirror = (): void => {
  if (mirrorTimer) clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => {
    mirrorTimer = null;
    void mirrorToNative();
  }, MIRROR_DEBOUNCE_MS);
};

/**
 * 落盘到 localStorage 并安排原生镜像
 */
const persist = (): void => {
  writeJsonStorage(SETTINGS_STORAGE_KEY, loadConfig());
  scheduleMirror();
};

/**
 * 取完整配置
 *
 * 首次读取时与默认值深合并，保证新增配置项在旧用户处也有值
 * @returns 完整配置对象，后续写入会原地修改同一实例
 */
export const loadConfig = (): SystemConfig => {
  if (!config) {
    config = deepMerge(defaultSystemConfig, readJsonStorage<unknown>(SETTINGS_STORAGE_KEY));
  }
  return config;
};

/**
 * 按点号路径读取配置项
 * @param keyPath - 形如 `player.fadeDuration`
 * @returns 配置值，路径不存在时为 undefined
 */
export const getConfigValue = (keyPath: string): unknown => getByPath(loadConfig(), keyPath);

/**
 * 按点号路径写入配置项
 * @param keyPath - 形如 `player.fadeDuration`
 * @param value - 新值
 */
export const setConfigValue = (keyPath: string, value: unknown): void => {
  setByPath(loadConfig(), keyPath, value);
  persist();
};

/**
 * 用外部配置整盘替换，缺失字段由默认值补齐
 * @param raw - 外部配置，通常来自备份文件
 */
export const replaceConfig = (raw: unknown): void => {
  config = deepMerge(defaultSystemConfig, raw);
  persist();
};

/**
 * 重置为出厂默认值
 */
export const resetConfig = (): void => {
  config = structuredClone(defaultSystemConfig);
  persist();
};
