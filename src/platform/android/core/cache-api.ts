import { storePlugin } from "../plugins/store";
import type { CacheApi } from "../types";
import { removePath } from "./json-file";
import { cachePath, getAppPaths, joinUnder } from "./paths";
import { getConfigValue, setConfigValue } from "./settings-store";
import { clearSongCache, songCache } from "./song-cache";
import {
  clearStorageDir,
  describeStorageDir,
  isMediaStoreRoot,
  isTreeUri,
  listStorageDir,
  pickStorageDirectory,
  statStorageDir,
} from "./storage-dir";

/** 缓存分类定义，id 与桌面 `electron/main/ipc/cache.ts` 完全对齐 */
interface CacheCategory {
  /** 分类 id，渲染层按此列表渲染条目 */
  id: string;
  /** 分类存储介质 */
  kind: "file" | "db";
  /** 相对缓存根目录的子目录 */
  dir: string;
}

/** 全部分类 */
const CATEGORIES: CacheCategory[] = [
  { id: "covers", kind: "file", dir: "covers" },
  { id: "artists", kind: "file", dir: "artists" },
  { id: "backgrounds", kind: "file", dir: "backgrounds" },
  { id: "songs", kind: "file", dir: "songs" },
  { id: "motionCovers", kind: "file", dir: "motion-covers" },
  { id: "lyric", kind: "db", dir: "lyric" },
  { id: "lyricTTML", kind: "db", dir: "lyric-ttml" },
  { id: "lyricMatch", kind: "db", dir: "lyric-match" },
];

/**
 * 判断目录是否需要经原生存储插件读写
 * @param dir - 目录值，可能是 SAF 树或 MediaStore 根
 * @returns 是否为外部目录
 */
const isExternalDir = (dir: string): boolean => isTreeUri(dir) || isMediaStoreRoot(dir);

/**
 * 判断分类是否固定在应用私有缓存根
 *
 * 歌曲缓存被原生播放器按真实文件路径读取，歌词库由各自的同步流程管理，二者都不跟随 cache.dir
 * @param category - 缓存分类
 * @returns 是否固定
 */
const isPinnedCategory = (category: CacheCategory): boolean =>
  category.kind === "db" || category.id === "songs";

/**
 * 取分类目录
 * @param root - 当前缓存根
 * @param category - 缓存分类
 * @returns 分类目录，外部目录下为「根展示路径/子目录」
 */
const categoryDir = async (root: string, category: CacheCategory): Promise<string> => {
  if (isPinnedCategory(category)) return cachePath(category.dir);
  if (!isExternalDir(root)) return joinUnder(root, category.dir);
  const { displayPath } = await describeStorageDir(root);
  return joinUnder(displayPath, category.dir);
};

/**
 * 统计单个分类占用
 * @param root - 当前缓存根
 * @param category - 缓存分类
 * @returns 分类 id、介质、目录与字节数
 */
const statCategory = async (
  root: string,
  category: CacheCategory,
): Promise<{ id: string; kind: "file" | "db"; path: string; size: number }> => {
  const path = await categoryDir(root, category);
  try {
    const { bytes } =
      !isPinnedCategory(category) && isExternalDir(root)
        ? await statStorageDir(root, category.dir)
        : await storePlugin.statDir({ path });
    return { id: category.id, kind: category.kind, path, size: bytes };
  } catch {
    // 目录尚未创建属于正常状态，占用按 0 上报
    return { id: category.id, kind: category.kind, path, size: 0 };
  }
};

/**
 * 清空单个分类
 * @param root - 当前缓存根
 * @param category - 缓存分类
 */
const clearCategory = async (root: string, category: CacheCategory): Promise<void> => {
  if (category.id === "songs") {
    await clearSongCache();
    return;
  }
  if (!isPinnedCategory(category) && isExternalDir(root)) {
    await clearStorageDir(root, category.dir);
    return;
  }
  const path = await cachePath(category.dir);
  await removePath(path);
  try {
    await storePlugin.mkdir({ path });
  } catch (error) {
    console.warn(`[android] 重建缓存目录 ${path} 失败`, error);
  }
};

/**
 * 取用户配置的缓存目录
 * @returns 配置目录，未配置时为应用缓存根目录
 */
const currentCacheDir = async (): Promise<string> => {
  const configured = getConfigValue("cache.dir");
  if (typeof configured === "string" && configured.length > 0) return configured;
  return (await getAppPaths()).cache;
};

/**
 * 创建缓存分组实现
 *
 * 缓存根跟随 `cache.dir`，可选 SAF 树或 MediaStore 根；歌曲缓存与歌词库固定留在应用私有目录，
 * 原生播放器只吃真实文件路径
 * @returns 缓存 API
 */
export const createCacheApi = (): CacheApi => ({
  getStats: async () => {
    const root = await currentCacheDir();
    return Promise.all(CATEGORIES.map((category) => statCategory(root, category)));
  },
  clear: async (id) => {
    const category = CATEGORIES.find((item) => item.id === id);
    if (!category) {
      console.warn(`[android] 未知缓存分类 ${id}`);
      return;
    }
    await clearCategory(await currentCacheDir(), category);
  },
  clearAllByKind: async (kind) => {
    const root = await currentCacheDir();
    for (const category of CATEGORIES) {
      if (category.kind === kind) await clearCategory(root, category);
    }
  },
  getDir: currentCacheDir,
  pickDir: async () => {
    const current = await currentCacheDir();
    const picked = await pickStorageDirectory();
    if (picked.canceled || !picked.dir) return { ok: false, dir: current, reason: "canceled" };
    const entries = await listStorageDir(picked.dir);
    if (entries.length > 0) return { ok: false, dir: current, reason: "notEmpty" };
    // 切走后旧位置的缓存再也访问不到，先清掉再落配置
    for (const category of CATEGORIES) {
      if (category.kind === "file" && !isPinnedCategory(category)) {
        await clearCategory(current, category);
      }
    }
    setConfigValue("cache.dir", picked.dir);
    return { ok: true, dir: picked.dir };
  },
  resetDir: async () => {
    const root = await currentCacheDir();
    // 只清理文件类缓存，歌词数据库由各自的同步流程管理
    for (const category of CATEGORIES) {
      if (category.kind === "file") await clearCategory(root, category);
    }
    setConfigValue("cache.dir", null);
    return (await getAppPaths()).cache;
  },
  song: songCache,
});
