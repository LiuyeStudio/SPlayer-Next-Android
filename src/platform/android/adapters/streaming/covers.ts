import { Capacitor } from "@capacitor/core";
import { httpPlugin } from "../../plugins/http";
import { storePlugin } from "../../plugins/store";

/** 封面缓存目录，位于应用缓存根目录下，由原生插件创建 */
const COVER_DIR = "streaming-covers";
/** 内存缓存上限，超出后淘汰最久未使用的条目并删除对应文件 */
const MAX_COVER_CACHE = 200;
/** 单次返回最多补齐的封面数量，避免大媒体库一次性下载过多图片 */
const MAX_COVERS_PER_VIEW = 300;
/** 并发下载数，避免同时打开过多连接 */
const COVER_CONCURRENCY = 6;

/** 封面引用，解析自 `streaming-cover://` 地址 */
export interface StreamingCoverRef {
  /** 服务器 ID */
  serverId: string;
  /** 服务端封面 ID */
  coverId: string;
  /** 目标尺寸 */
  size: number;
  /** 封面版本标识，服务端封面变更后地址随之变化 */
  tag?: string;
}

/** 已缓存的封面 */
interface CachedCover {
  /** 本地文件路径 */
  path: string;
  /** WebView 可加载的同源地址 */
  url: string;
}

/** `streaming-cover://` 地址到本地封面的缓存，按插入顺序淘汰 */
const coverCache = new Map<string, CachedCover>();
/** 正在下载的封面，同一地址只下载一次 */
const pendingCovers = new Map<string, Promise<string | undefined>>();

/**
 * 生成封面占位地址
 *
 * 与桌面主进程的协议保持一致，Android 侧由本模块换成缓存文件地址
 * @param serverId - 服务器 ID
 * @param coverId - 服务端封面 ID
 * @param size - 目标尺寸
 * @param tag - 封面版本标识
 * @returns 占位地址，缺少封面 ID 时为 undefined
 */
export const streamingCoverUrl = (
  serverId: string,
  coverId: string | undefined,
  size: number,
  tag?: string,
): string | undefined => {
  if (!coverId) return undefined;
  const params = new URLSearchParams({ serverId, coverId, size: String(size) });
  if (tag) params.set("tag", tag);
  return `streaming-cover://image?${params.toString()}`;
};

/**
 * 解析封面占位地址
 * @param source - 占位地址
 * @returns 封面引用，非占位地址时为 null
 */
export const parseStreamingCoverUrl = (source: string): StreamingCoverRef | null => {
  try {
    const url = new URL(source);
    if (url.protocol !== "streaming-cover:") return null;
    const serverId = url.searchParams.get("serverId");
    const coverId = url.searchParams.get("coverId");
    const size = Number(url.searchParams.get("size") ?? 0);
    if (!serverId || !coverId || !Number.isFinite(size) || size <= 0) return null;
    const tag = url.searchParams.get("tag") ?? undefined;
    return { serverId, coverId, size, tag };
  } catch {
    return null;
  }
};

/**
 * 生成稳定的封面文件名，避免不同服务器或尺寸互相覆盖
 * @param source - 封面占位地址
 * @returns 不含后缀的文件名
 */
const coverFileName = (source: string): string => {
  let hash = 5381;
  for (let index = 0; index < source.length; index++)
    hash = (hash * 33 + source.charCodeAt(index)) | 0;
  return `${(hash >>> 0).toString(36)}-${source.length}`;
};

/**
 * 按上限淘汰最久未使用的封面
 */
const pruneCovers = (): void => {
  while (coverCache.size > MAX_COVER_CACHE) {
    const oldest = coverCache.keys().next();
    if (oldest.done) return;
    const entry = coverCache.get(oldest.value);
    coverCache.delete(oldest.value);
    if (entry)
      void storePlugin.remove({ path: entry.path }).catch((error: unknown) => {
        console.warn(`[android] 封面缓存删除失败 ${entry.path}`, error);
      });
  }
};

/**
 * 下载封面到缓存目录
 * @param source - 封面占位地址
 * @param loadRemoteUrl - 生成带鉴权的真实地址
 * @returns 可在 WebView 中加载的地址，失败时为 undefined
 */
const downloadCover = async (
  source: string,
  loadRemoteUrl: () => Promise<string>,
): Promise<string | undefined> => {
  try {
    const remote = await loadRemoteUrl();
    const { savedPath } = await httpPlugin.request({
      url: remote,
      saveTo: { filename: `${COVER_DIR}/${coverFileName(source)}`, suffix: "jpg" },
    });
    if (!savedPath) return undefined;
    const entry: CachedCover = { path: savedPath, url: Capacitor.convertFileSrc(savedPath) };
    coverCache.set(source, entry);
    pruneCovers();
    return entry.url;
  } catch (error) {
    console.warn(`[android] 流媒体封面下载失败 ${source}`, error);
    return undefined;
  }
};

/**
 * 解析封面占位地址为缓存文件地址
 *
 * 命中内存缓存直接返回，同一地址的并发请求合并为一次下载
 * @param source - 封面占位地址
 * @param loadRemoteUrl - 生成带鉴权的真实地址
 * @returns 可在 WebView 中加载的地址，失败时为 undefined
 */
export const resolveStreamingCover = (
  source: string,
  loadRemoteUrl: () => Promise<string>,
): Promise<string | undefined> => {
  const cached = coverCache.get(source);
  if (cached) {
    coverCache.delete(source);
    coverCache.set(source, cached);
    return Promise.resolve(cached.url);
  }
  const pending = pendingCovers.get(source);
  if (pending) return pending;
  const task = downloadCover(source, loadRemoteUrl).finally(() => {
    pendingCovers.delete(source);
  });
  pendingCovers.set(source, task);
  return task;
};

/**
 * 批量补齐列表封面
 *
 * 未命中预算的条目会去掉占位地址，由界面回退到占位图，
 * 避免暴露无法加载的 `streaming-cover://` 地址
 * @param items - 带封面的条目
 * @param resolveRemote - 把占位地址换成可加载地址
 * @param budget - 本次最多补齐的条目数
 * @returns 补齐封面后的条目
 */
export const hydrateStreamingCovers = async <T extends { cover?: string; coverOriginal?: string }>(
  items: T[],
  resolveRemote: (source: string) => Promise<string | undefined>,
  budget = MAX_COVERS_PER_VIEW,
): Promise<T[]> => {
  const hydrated: T[] = new Array(items.length);
  let used = 0;
  for (let start = 0; start < items.length; start += COVER_CONCURRENCY) {
    const chunk = items.slice(start, start + COVER_CONCURRENCY);
    await Promise.all(
      chunk.map(async (item, offset) => {
        const index = start + offset;
        if (!item.cover || used >= budget) {
          hydrated[index] = { ...item, cover: undefined, coverOriginal: undefined };
          return;
        }
        used += 1;
        const local = await resolveRemote(item.cover);
        // 大图沿用同一张 300px 缩略图，避免为整页列表额外下载原图
        hydrated[index] = local
          ? { ...item, cover: local, coverOriginal: local }
          : { ...item, cover: undefined, coverOriginal: undefined };
      }),
    );
  }
  return hydrated;
};
