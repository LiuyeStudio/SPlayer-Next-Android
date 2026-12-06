/**
 * 插件数据存储
 *
 * 每个插件独占 `paths.data/plugins/data/<pluginId>/` 目录，键值对按单文件 JSON 落盘，
 * 配额与桌面端 `electron/main/plugins/storage.ts` 对齐：单插件数据总量 4MB
 */

import { PluginErrorCodes } from "@shared/defaults/plugin-api";
import { dataPath } from "../core/paths";
import { storePlugin } from "../plugins/store";
import { pluginError } from "./errors";

/** 单插件数据目录容量上限，对齐桌面端单文件 4MB 上限 */
const MAX_PLUGIN_DATA_BYTES = 4 * 1024 * 1024;

/** 键名长度上限，避免超出文件系统文件名限制 */
const MAX_KEY_LENGTH = 64;

/** 同一插件的存储操作串行执行，避免并发写覆盖 */
const queues = new Map<string, Promise<unknown>>();

/**
 * 取插件数据目录
 * @param pluginId - 插件 id
 * @returns 目录绝对路径
 */
const dataDir = (pluginId: string): Promise<string> => dataPath("plugins", "data", pluginId);

/**
 * 校验键名合法性
 * @param key - 调用方传入的键名
 * @returns 合法键名
 */
const assertKey = (key: unknown): string => {
  if (typeof key !== "string" || !key.trim() || key.length > MAX_KEY_LENGTH) {
    throw pluginError(PluginErrorCodes.UNKNOWN, "invalid storage key");
  }
  return key;
};

/**
 * 取键对应的文件路径
 * @param pluginId - 插件 id
 * @param key - 键名
 * @returns 文件绝对路径
 */
const keyFile = async (pluginId: string, key: string): Promise<string> =>
  `${await dataDir(pluginId)}/${encodeURIComponent(key)}.json`;

/**
 * 串行执行同一插件的存储操作
 * @param pluginId - 插件 id
 * @param operation - 待执行操作
 * @returns 操作结果
 */
const enqueue = <T>(pluginId: string, operation: () => Promise<T>): Promise<T> => {
  const previous = queues.get(pluginId) ?? Promise.resolve();
  const next = previous.then(operation, operation);
  queues.set(
    pluginId,
    next.catch(() => undefined),
  );
  return next;
};

/**
 * 统计插件数据目录占用
 * @param pluginId - 插件 id
 * @returns 已占用字节数
 */
const usageOf = async (pluginId: string): Promise<number> => {
  try {
    const { bytes } = await storePlugin.statDir({ path: await dataDir(pluginId) });
    return bytes;
  } catch {
    return 0;
  }
};

/**
 * 读取单个键
 * @param pluginId - 插件 id
 * @param key - 键名
 * @returns 键值，不存在时为 undefined
 */
export const storageGet = (pluginId: string, key: unknown): Promise<unknown> =>
  enqueue(pluginId, async () => {
    try {
      const { text } = await storePlugin.readText({
        path: await keyFile(pluginId, assertKey(key)),
      });
      return JSON.parse(text) as unknown;
    } catch {
      return undefined;
    }
  });

/**
 * 写入单个键，超过配额时抛错
 * @param pluginId - 插件 id
 * @param key - 键名
 * @param value - 可 JSON 序列化的值
 */
export const storageSet = (pluginId: string, key: unknown, value: unknown): Promise<void> =>
  enqueue(pluginId, async () => {
    const path = await keyFile(pluginId, assertKey(key));
    const text = JSON.stringify(value ?? null);
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > MAX_PLUGIN_DATA_BYTES) {
      throw pluginError(PluginErrorCodes.UNKNOWN, "storage quota exceeded");
    }
    let previousBytes = 0;
    try {
      const { text: previous } = await storePlugin.readText({ path });
      previousBytes = new TextEncoder().encode(previous).byteLength;
    } catch {
      previousBytes = 0;
    }
    const usage = await usageOf(pluginId);
    if (usage - previousBytes + bytes > MAX_PLUGIN_DATA_BYTES) {
      throw pluginError(PluginErrorCodes.UNKNOWN, "storage quota exceeded");
    }
    await storePlugin.mkdir({ path: await dataDir(pluginId) });
    await storePlugin.writeText({ path, text });
  });

/**
 * 删除单个键
 * @param pluginId - 插件 id
 * @param key - 键名
 */
export const storageRemove = (pluginId: string, key: unknown): Promise<void> =>
  enqueue(pluginId, async () => {
    await storePlugin.remove({ path: await keyFile(pluginId, assertKey(key)) });
  });

/**
 * 列出插件的全部键名
 * @param pluginId - 插件 id
 * @returns 键名列表
 */
export const storageKeys = (pluginId: string): Promise<string[]> =>
  enqueue(pluginId, async () => {
    try {
      const { entries } = await storePlugin.list({ path: await dataDir(pluginId) });
      return entries
        .filter((entry) => !entry.isDirectory && entry.name.endsWith(".json"))
        .map((entry) => {
          try {
            return decodeURIComponent(entry.name.slice(0, -".json".length));
          } catch {
            return "";
          }
        })
        .filter((name) => Boolean(name));
    } catch {
      return [];
    }
  });

/**
 * 清空插件数据目录，卸载插件时调用
 * @param pluginId - 插件 id
 */
export const storageDrop = async (pluginId: string): Promise<void> => {
  queues.delete(pluginId);
  await storePlugin.remove({ path: await dataDir(pluginId) });
};
