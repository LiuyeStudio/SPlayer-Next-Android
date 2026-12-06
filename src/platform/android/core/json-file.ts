import { storePlugin } from "../plugins/store";

/**
 * 读取 JSON 文件
 *
 * 文件缺失、解析失败都视为「没有数据」，避免调用方为首次启动写分支
 * @param path - 完整路径
 * @returns 解析后的内容，不可用时为 null
 */
export const readJsonFile = async <T>(path: string): Promise<T | null> => {
  try {
    const { exists } = await storePlugin.exists({ path });
    if (!exists) return null;
    const { text } = await storePlugin.readText({ path });
    return JSON.parse(text) as T;
  } catch (error) {
    console.warn(`[android] 读取 ${path} 失败`, error);
    return null;
  }
};

/**
 * 写入 JSON 文件，目录不存在时先创建
 * @param path - 完整路径
 * @param value - 可序列化内容
 */
export const writeJsonFile = async (path: string, value: unknown): Promise<void> => {
  const slash = path.lastIndexOf("/");
  try {
    if (slash > 0) await storePlugin.mkdir({ path: path.slice(0, slash) });
    await storePlugin.writeText({ path, text: JSON.stringify(value) });
  } catch (error) {
    console.warn(`[android] 写入 ${path} 失败`, error);
  }
};

/**
 * 删除文件或目录，不存在时忽略
 * @param path - 完整路径
 */
export const removePath = async (path: string): Promise<void> => {
  try {
    await storePlugin.remove({ path });
  } catch (error) {
    console.warn(`[android] 删除 ${path} 失败`, error);
  }
};
