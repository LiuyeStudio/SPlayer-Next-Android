import type { ConfigApi } from "@shared/types/settings";
import { pickFile, saveBlob } from "./file-transfer";
import {
  getConfigValue,
  loadConfig,
  replaceConfig,
  resetConfig,
  setConfigValue,
} from "./settings-store";

/** 备份文件名前缀 */
const BACKUP_PREFIX = "splayer-settings";

/** 导入结果类型，与桌面主进程保持一致 */
type ImportResult =
  { ok: true; data: unknown } | { ok: false; reason: "canceled" | "readFailed" | "parseFailed" };

/**
 * 把配置写入用户选择的文件
 *
 * Android 没有系统保存对话框，改为交给 WebView 下载器落盘
 * @param payload - 待导出的配置内容
 * @returns 导出结果
 */
const exportToFile = async (
  payload: unknown,
): Promise<{ ok: boolean; reason?: "canceled" | "writeFailed" }> => {
  try {
    const text = JSON.stringify(payload, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    const day = new Date().toISOString().slice(0, 10);
    saveBlob(blob, `${BACKUP_PREFIX}-${day}.json`);
    return { ok: true };
  } catch (error) {
    console.warn("[android] 导出配置失败", error);
    return { ok: false, reason: "writeFailed" };
  }
};

/**
 * 读取用户选择的配置文件
 * @returns 解析后的配置内容，取消或失败时给出原因
 */
const importFromFile = async (): Promise<ImportResult> => {
  const file = await pickFile("application/json,.json");
  if (!file) return { ok: false, reason: "canceled" };
  let text: string;
  try {
    text = await file.text();
  } catch (error) {
    console.warn("[android] 读取配置文件失败", error);
    return { ok: false, reason: "readFailed" };
  }
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch (error) {
    console.warn("[android] 解析配置文件失败", error);
    return { ok: false, reason: "parseFailed" };
  }
};

/**
 * 创建配置分组实现
 *
 * Android 没有主进程，配置直接落在 WebView 的 localStorage，
 * 首次读取时与共享默认值深合并，并把变更镜像到原生偏好
 * @returns 配置 API
 */
export const createConfigApi = (): ConfigApi => ({
  get: async (keyPath) => getConfigValue(keyPath),
  set: async (keyPath, value) => {
    setConfigValue(keyPath, value);
  },
  getAll: async () => structuredClone(loadConfig()),
  reset: async () => {
    resetConfig();
  },
  replaceAll: async (configValue) => {
    replaceConfig(configValue);
  },
  exportToFile,
  importFromFile,
});
