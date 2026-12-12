import { Capacitor } from "@capacitor/core";
import type { FileEntryInfo } from "../plugins/store";
import { storePlugin } from "../plugins/store";
import type { StorageAudioDetails, StorageEntry, StorageWriteResult } from "../plugins/storage";
import { storagePlugin } from "../plugins/storage";

/** 存储插件的结果类型，业务侧统一从 core 层取 */
export type { StorageAudioDetails, StorageEntry, StorageWriteResult };

/** MediaStore 伪根前缀，伪根没有目录 uri，只能靠相对公共目录的路径定位 */
export const MEDIASTORE_PREFIX = "mediastore:";

/** 默认下载目录，落在系统公共音乐目录 */
export const DEFAULT_DOWNLOAD_ROOT = "mediastore:Music";

/** content:// 前缀，SAF 目录树与 MediaStore 文档地址都以它开头 */
const CONTENT_PREFIX = "content://";

/** 旧系统公共目录权限的申请结果，只缓存成功，被拒后下次调用会重新弹框 */
let storageAccessGranted = false;

/** 目录描述 */
export interface StorageDirDescription {
  /** 目录名 */
  name: string;
  /** 人可读的展示路径 */
  displayPath: string;
  /** 是否可写 */
  writable: boolean;
}

/** 目录占用统计，字节为单位 */
export interface StorageDirStats {
  /** 总字节大小 */
  bytes: number;
  /** 文件数量 */
  files: number;
}

/**
 * 判断是否是 SAF 目录树地址
 * @param dir - 目录地址
 * @returns content:// 开头时为 true
 */
export const isTreeUri = (dir: string): boolean => dir.startsWith(CONTENT_PREFIX);

/**
 * 判断是否是 MediaStore 伪根
 * @param dir - 目录地址
 * @returns mediastore: 开头时为 true
 */
export const isMediaStoreRoot = (dir: string): boolean => dir.startsWith(MEDIASTORE_PREFIX);

/**
 * 申请旧系统写公共目录所需的权限
 * @returns 已获得权限时为 true
 */
export const ensureStorageAccess = async (): Promise<boolean> => {
  if (storageAccessGranted) return true;
  const { granted } = await storagePlugin.ensureStorageAccess();
  storageAccessGranted = granted;
  return granted;
};

/**
 * 在目录下拼接相对路径
 * @param dir - 目录地址或相对路径
 * @param relativePath - 相对路径
 * @returns 拼接结果，相对路径为空时原样返回目录
 */
const joinUnder = (dir: string, relativePath?: string): string => {
  const base = dir.replace(/\/+$/, "");
  const relative = (relativePath ?? "").replace(/^\/+|\/+$/g, "");
  return relative ? `${base}/${relative}` : base;
};

/**
 * 取路径的末段
 * @param target - 路径
 * @returns 末段名称
 */
const lastSegment = (target: string): string => {
  const segments = target.replace(/\/+$/, "").split("/");
  return segments[segments.length - 1];
};

/**
 * 在原生存储插件上执行调用
 *
 * MediaStore 伪根在旧系统上要先拿到写权限，调用方不必自己关心这一步
 * @param dir - 存储根
 * @param run - 原生调用
 * @returns 原生调用结果
 */
const nativeStorageCall = async <T>(dir: string, run: () => Promise<T>): Promise<T> => {
  if (isMediaStoreRoot(dir) && !(await ensureStorageAccess())) {
    throw new Error("没有访问公共目录的权限");
  }
  return run();
};

/**
 * 拉起系统目录选择器
 * @returns 选择结果，取消时 canceled 为 true
 */
export const pickStorageDirectory = async (): Promise<{
  canceled: boolean;
  dir?: string;
  displayPath?: string;
  name?: string;
}> => {
  const picked = await storagePlugin.pickDirectory();
  if (picked.canceled || !picked.uri) return { canceled: true };
  return { canceled: false, dir: picked.uri, displayPath: picked.path, name: picked.name };
};

/**
 * 读取目录信息
 * @param dir - 目录地址，SAF 树、MediaStore 伪根或应用私有绝对路径
 * @returns 目录名、展示路径与可写标志
 */
export const describeStorageDir = async (dir: string): Promise<StorageDirDescription> => {
  if (!isTreeUri(dir) && !isMediaStoreRoot(dir)) {
    return { name: lastSegment(dir), displayPath: dir, writable: true };
  }
  const info = await nativeStorageCall(dir, () => storagePlugin.describe({ uri: dir }));
  return { name: info.name, displayPath: info.path, writable: info.writable };
};

/**
 * 列出目录的一层子项
 * @param dir - 目录地址
 * @param relativePath - 相对目录地址的子路径
 * @returns 子项列表，目录不存在时为空
 */
export const listStorageDir = async (
  dir: string,
  relativePath?: string,
): Promise<StorageEntry[]> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    const result = await nativeStorageCall(dir, () =>
      storagePlugin.list({ uri: dir, relativePath }),
    );
    return result.entries;
  }
  const target = joinUnder(dir, relativePath);
  const { exists } = await storePlugin.exists({ path: target });
  if (!exists) return [];
  const { entries } = await storePlugin.list({ path: target });
  return entries.map((entry) => toLocalEntry(relativePath, entry));
};

/**
 * 解析相对路径指向的条目
 * @param dir - 目录地址
 * @param relativePath - 相对路径，空串表示目录本身
 * @returns 条目，不存在时为 null
 */
export const resolveStorageEntry = async (
  dir: string,
  relativePath: string,
): Promise<StorageEntry | null> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    const entry = await nativeStorageCall(dir, () =>
      storagePlugin.resolve({ uri: dir, relativePath }),
    );
    return entry.uri ? (entry as StorageEntry) : null;
  }
  if (!relativePath) {
    return {
      uri: dir,
      name: lastSegment(dir),
      relativePath: "",
      isDirectory: true,
      size: 0,
      modifiedAt: 0,
    };
  }
  const segments = relativePath.split("/").filter(Boolean);
  const name = segments[segments.length - 1];
  const parent = segments.length > 1 ? joinUnder(dir, segments.slice(0, -1).join("/")) : dir;
  const { entries } = await storePlugin.list({ path: parent });
  const found = entries.find((entry) => entry.name === name);
  if (!found) return null;
  return toLocalEntry(segments.slice(0, -1).join("/"), found, relativePath);
};

/**
 * 读取文本文件
 * @param dir - 目录地址
 * @param relativePath - 文件相对路径
 * @returns 文件文本
 */
export const readStorageText = async (dir: string, relativePath: string): Promise<string> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    const result = await nativeStorageCall(dir, () =>
      storagePlugin.readText({ uri: dir, relativePath }),
    );
    return result.text;
  }
  const { text } = await storePlugin.readText({ path: joinUnder(dir, relativePath) });
  return text;
};

/**
 * 写入文本文件，父目录会自动创建
 * @param dir - 目录地址
 * @param relativePath - 文件相对路径
 * @param text - 文件文本
 * @param mime - MIME 类型，缺省按纯文本处理
 * @returns 写入后的条目地址与大小
 */
export const writeStorageText = async (
  dir: string,
  relativePath: string,
  text: string,
  mime?: string,
): Promise<StorageWriteResult> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    return nativeStorageCall(dir, () =>
      storagePlugin.writeText({ uri: dir, relativePath, text, mime }),
    );
  }
  const target = joinUnder(dir, relativePath);
  const { size } = await storePlugin.writeText({ path: target, text });
  return { uri: target, size };
};

/**
 * 创建目录
 * @param dir - 目录地址
 * @param relativePath - 目录相对路径
 * @returns 目录地址与是否新建
 */
export const mkdirStorageDir = async (
  dir: string,
  relativePath: string,
): Promise<{ uri: string; created: boolean }> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    return nativeStorageCall(dir, () => storagePlugin.mkdir({ uri: dir, relativePath }));
  }
  const target = joinUnder(dir, relativePath);
  const { exists } = await storePlugin.exists({ path: target });
  if (exists) return { uri: target, created: false };
  await storePlugin.mkdir({ path: target });
  return { uri: target, created: true };
};

/**
 * 把应用目录内的文件复制到存储目录
 *
 * 应用私有目录之间没有本地复制能力，这条路径只支持 SAF 树与 MediaStore 伪根
 * @param dir - 目录地址
 * @param relativePath - 目标文件相对路径
 * @param sourcePath - 应用数据目录或缓存目录内的源文件
 * @param mime - MIME 类型，缺省按二进制流处理
 * @returns 写入后的条目地址与大小
 */
export const copyFileToStorage = async (
  dir: string,
  relativePath: string,
  sourcePath: string,
  mime?: string,
): Promise<StorageWriteResult> => {
  return nativeStorageCall(dir, () =>
    storagePlugin.copyFromPath({ uri: dir, relativePath, sourcePath, mime }),
  );
};

/**
 * 把存储目录内的文件复制到应用目录
 * @param dir - 目录地址
 * @param relativePath - 源文件相对路径
 * @param destPath - 应用数据目录或缓存目录内的目标路径
 * @returns 目标路径与字节大小
 */
export const copyStorageToPath = async (
  dir: string,
  relativePath: string,
  destPath: string,
): Promise<{ path: string; size: number }> =>
  nativeStorageCall(dir, () => storagePlugin.copyToPath({ uri: dir, relativePath, destPath }));

/**
 * 删除条目，目录递归删除
 * @param dir - 目录地址
 * @param relativePath - 条目相对路径
 * @returns 实际删除时为 true
 */
export const removeStorageEntry = async (dir: string, relativePath: string): Promise<boolean> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    const result = await nativeStorageCall(dir, () =>
      storagePlugin.remove({ uri: dir, relativePath }),
    );
    return result.removed;
  }
  const target = joinUnder(dir, relativePath);
  const { exists } = await storePlugin.exists({ path: target });
  if (!exists) return false;
  await storePlugin.remove({ path: target });
  return true;
};

/**
 * 统计目录占用
 * @param dir - 目录地址
 * @param relativePath - 相对目录地址的子路径
 * @returns 总字节数与文件数量
 */
export const statStorageDir = async (
  dir: string,
  relativePath?: string,
): Promise<StorageDirStats> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    return nativeStorageCall(dir, () => storagePlugin.statDir({ uri: dir, relativePath }));
  }
  return storePlugin.statDir({ path: joinUnder(dir, relativePath) });
};

/**
 * 清空目录下的子项，保留目录本身
 * @param dir - 目录地址
 * @param relativePath - 相对目录地址的子路径
 * @returns 删除的子项数量
 */
export const clearStorageDir = async (dir: string, relativePath?: string): Promise<number> => {
  if (isTreeUri(dir) || isMediaStoreRoot(dir)) {
    const result = await nativeStorageCall(dir, () =>
      storagePlugin.clearDir({ uri: dir, relativePath }),
    );
    return result.removed;
  }
  const entries = await listStorageDir(dir, relativePath);
  for (const entry of entries) await storePlugin.remove({ path: entry.uri });
  return entries.length;
};

/**
 * 把条目地址换成同源的可用地址，可直接给 img 或 audio 使用
 * @param uri - 条目地址
 * @returns WebView 可访问的地址
 */
export const storageEntryUrl = (uri: string): string => Capacitor.convertFileSrc(uri);

/**
 * 读取音频标签与音频参数
 * @param uri - 音频条目地址
 * @returns 标签、时长与音频参数
 */
export const probeStorageAudio = (uri: string): Promise<StorageAudioDetails> =>
  storagePlugin.probeAudio({ uri: uri.startsWith(CONTENT_PREFIX) ? uri : `file://${uri}` });

/**
 * 用系统应用打开目录或文件
 * @param target - content:// 地址、MediaStore 伪根或应用目录内的路径
 * @returns 成功拉起系统应用时为 true
 */
export const openStorageTarget = async (target: string): Promise<boolean> => {
  const { opened } = isTreeUri(target)
    ? await storagePlugin.openPath({ uri: target })
    : await storagePlugin.openPath({ path: target });
  return opened;
};

/**
 * 把 storePlugin 的目录项适配成存储条目
 * @param relativePath - 父目录的相对路径
 * @param file - storePlugin 返回的目录项
 * @param relative - 直接给出的完整相对路径，缺省时按父路径与文件名拼接
 * @returns 与存储插件同形状的条目
 */
const toLocalEntry = (
  relativePath: string | undefined,
  file: FileEntryInfo,
  relative?: string,
): StorageEntry => ({
  uri: file.path,
  name: file.name,
  relativePath: relative ?? joinUnder(relativePath ?? "", file.name),
  isDirectory: file.isDirectory,
  size: file.size,
  modifiedAt: file.modifiedAt,
});
