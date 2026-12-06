import { defaultHotkeyConfig } from "@shared/defaults/hotkeys";
import type {
  HotkeyActionId,
  HotkeyApi,
  HotkeyConfig,
  HotkeyProbeResult,
} from "@shared/types/hotkey";
import { deepMerge } from "./deep-merge";
import { readJsonStorage, writeJsonStorage } from "./local-storage";

/** 快捷键配置键 */
const STORAGE_KEY = "splayer:hotkeys";

/** 空退订函数 */
const noop = (): void => {};

/**
 * 读取快捷键配置并与出厂默认值合并
 * @returns 完整快捷键配置
 */
const load = (): HotkeyConfig =>
  deepMerge(defaultHotkeyConfig, readJsonStorage<unknown>(STORAGE_KEY));

/**
 * 保存快捷键配置
 * @param config - 待保存配置
 * @returns 保存后的配置，便于直接回给渲染层
 */
const save = (config: HotkeyConfig): HotkeyConfig => {
  writeJsonStorage(STORAGE_KEY, config);
  return config;
};

/**
 * 创建快捷键分组实现
 *
 * Android 没有系统级全局快捷键，绑定表仅做本地持久化，
 * 由渲染层自身的键盘处理消费 inApp 绑定
 * @returns 快捷键 API
 */
export const createHotkeyApi = (): HotkeyApi => ({
  getAll: async () => load(),
  set: async (id: HotkeyActionId, binding) => {
    const config = load();
    config.bindings[id] = { ...binding };
    return save(config);
  },
  reset: async (id?: HotkeyActionId) => {
    if (!id) return save(structuredClone(defaultHotkeyConfig));
    const config = load();
    config.bindings[id] = { ...defaultHotkeyConfig.bindings[id] };
    return save(config);
  },
  setGlobalEnabled: async (enabled) => {
    const config = load();
    config.globalEnabled = enabled;
    return save(config);
  },
  // 没有系统层注册能力，任何 accelerator 都不可能占用
  probe: async (_accelerator: string): Promise<HotkeyProbeResult> => "invalid",
  setRecording: async () => {},
  getConflicts: async () => [],
  onTrigger: () => noop,
  onConflicts: () => noop,
});
