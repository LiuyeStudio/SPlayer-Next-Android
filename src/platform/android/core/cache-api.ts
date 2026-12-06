import { storePlugin } from "../plugins/store";
import type { CacheApi } from "../types";
import { removePath } from "./json-file";
import { cachePath, getAppPaths } from "./paths";
import { getConfigValue } from "./settings-store";
import { clearSongCache, songCache } from "./song-cache";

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
 * 取分类目录
 * @param category - 缓存分类
 * @returns 分类目录完整路径
 */
const categoryDir = (category: CacheCategory): Promise<string> => cachePath(category.dir);

/**
 * 统计单个分类占用
 * @param category - 缓存分类
 * @returns 分类 id、介质、目录与字节数
 */
const statCategory = async (
  category: CacheCategory,
): Promise<{ id: string; kind: "file" | "db"; path: string; size: number }> => {
  const path = await categoryDir(category);
  try {
    const { bytes } = await storePlugin.statDir({ path });
    return { id: category.id, kind: category.kind, path, size: bytes };
  } catch {
    // 目录尚未创建属于正常状态，占用按 0 上报
    return { id: category.id, kind: category.kind, path, size: 0 };
  }
};

/**
 * 清空单个分类
 * @param category - 缓存分类
 */
const clearCategory = async (category: CacheCategory): Promise<void> => {
  const path = await categoryDir(category);
  if (category.id === "songs") {
    await clearSongCache();
    return;
  }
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
 * 缓存目录固定在应用缓存根下，歌曲缓存通过原生 HTTP 插件落盘，
 * 播放时用 `convertFileSrc` 换成 WebView 可加载的同源地址
 * @returns 缓存 API
 */
export const createCacheApi = (): CacheApi => ({
  getStats: async () => Promise.all(CATEGORIES.map(statCategory)),
  clear: async (id) => {
    const category = CATEGORIES.find((item) => item.id === id);
    if (!category) {
      console.warn(`[android] 未知缓存分类 ${id}`);
      return;
    }
    await clearCategory(category);
  },
  clearAllByKind: async (kind) => {
    const targets = CATEGORIES.filter((category) => category.kind === kind);
    for (const category of targets) await clearCategory(category);
  },
  getDir: currentCacheDir,
  // Android 没有目录选择器，也不会出现"非空目录"校验场景
  pickDir: async () => ({ ok: false, dir: await currentCacheDir(), reason: "canceled" }),
  resetDir: async () => {
    // 只清理文件类缓存，歌词数据库由各自的同步流程管理
    for (const category of CATEGORIES) {
      if (category.kind === "file") await clearCategory(category);
    }
    return (await getAppPaths()).cache;
  },
  song: songCache,
});
