import { storePlugin, type AppPaths } from "../plugins/store";

/** 目录布局缓存，原生侧布局在应用运行期间不会变化 */
let cachedPaths: AppPaths | null = null;

/**
 * 读取原生目录布局并缓存
 *
 * 每次跨桥调用都有往返开销，而布局在整个进程生命周期内固定，因此只取一次
 * @returns 应用目录布局
 */
export const getAppPaths = async (): Promise<AppPaths> => {
  if (!cachedPaths) cachedPaths = await storePlugin.getPaths();
  return cachedPaths;
};

/**
 * 在指定根目录下拼接子路径
 * @param root - 根目录
 * @param segments - 子路径片段，两侧多余斜杠会被规范化
 * @returns 拼接后的完整路径
 */
export const joinUnder = (root: string, ...segments: string[]): string =>
  [root.replace(/\/+$/, ""), ...segments.map((segment) => segment.replace(/^\/+/, ""))].join("/");

/**
 * 取数据根目录下的路径
 * @param segments - 相对数据根目录的路径片段
 * @returns 完整路径
 */
export const dataPath = async (...segments: string[]): Promise<string> =>
  joinUnder((await getAppPaths()).data, ...segments);

/**
 * 取缓存根目录下的路径
 * @param segments - 相对缓存根目录的路径片段
 * @returns 完整路径
 */
export const cachePath = async (...segments: string[]): Promise<string> =>
  joinUnder((await getAppPaths()).cache, ...segments);
