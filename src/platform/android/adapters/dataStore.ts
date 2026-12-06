import { Capacitor } from "@capacitor/core";
import { joinPath, storePlugin, type AppPaths } from "../plugins/store";

let pathsCache: AppPaths | null = null;

/**
 * 读取应用目录布局，结果在会话内缓存
 * @returns 目录布局
 */
export const appPaths = async (): Promise<AppPaths> => {
  if (!pathsCache) pathsCache = await storePlugin.getPaths();
  return pathsCache;
};

/**
 * 拼接数据根目录下的文件路径
 * @param name - 文件名
 * @returns 绝对路径
 */
export const dataFilePath = async (name: string): Promise<string> =>
  joinPath(await appPaths(), name);

/**
 * 读取 JSON 文件
 * @param path - 文件路径
 * @returns 解析结果，文件缺失或损坏时返回 null
 */
export const readDataJson = async <T>(path: string): Promise<T | null> => {
  try {
    const { text } = await storePlugin.readText({ path });
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

/**
 * 写入 JSON 文件
 * @param path - 目标路径
 * @param value - 待序列化内容
 */
export const writeDataJson = async (path: string, value: unknown): Promise<void> => {
  await storePlugin.writeText({ path, text: JSON.stringify(value) });
};

/**
 * 把绝对文件路径转换为 WebView 可访问的地址
 * @param path - 原始文件路径
 * @returns https 本地代理地址
 */
export const renderablePath = (path: string): string => Capacitor.convertFileSrc(path);

/**
 * 下载目录，必要时创建
 * @returns 下载目录绝对路径
 */
export const downloadsDirectory = async (): Promise<string> => {
  const directory = joinPath(await appPaths(), "downloads");
  try {
    await storePlugin.mkdir({ path: directory });
  } catch {
    // 目录已存在时插件可能抛错，忽略
  }
  return directory;
};
