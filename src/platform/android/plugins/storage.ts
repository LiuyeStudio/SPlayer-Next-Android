import { registerNativePlugin } from "../native";

/** 目录项信息 */
export interface StorageEntry {
  /** 条目地址，可直接用于 storageEntryUrl 或再次作为存储根 */
  uri: string;
  /** 条目名 */
  name: string;
  /** 相对存储根的路径，不含首尾斜杠 */
  relativePath: string;
  /** 是否目录 */
  isDirectory: boolean;
  /** 字节大小，目录为 0 */
  size: number;
  /** 修改时间毫秒，取不到时为 0 */
  modifiedAt: number;
}

/** 目录选择结果 */
export interface PickedDirectory {
  /** 用户是否放弃选择 */
  canceled: boolean;
  /** 目录地址，canceled 为 true 时缺省 */
  uri?: string;
  /** 目录名 */
  name?: string;
  /** 人可读的展示路径 */
  path?: string;
}

/** 存储根信息 */
export interface StorageDirInfo {
  /** 存储根地址 */
  uri: string;
  /** 目录名 */
  name: string;
  /** 人可读的展示路径 */
  path: string;
  /** 是否可写 */
  writable: boolean;
  /** 目录是否仍然存在 */
  exists: boolean;
}

/** 音频标签与音频参数，读不到的字段为空串或 0 */
export interface StorageAudioDetails {
  /** 音频地址 */
  uri: string;
  /** 标题 */
  title: string;
  /** 歌手 */
  artist: string;
  /** 专辑 */
  album: string;
  /** 专辑 ID，公共媒体库以外的存储根不提供 */
  albumId?: string;
  /** 时长毫秒 */
  duration: number;
  /** 字节大小 */
  size: number;
  /** 修改时间毫秒 */
  modifiedAt: number;
  /** 显示名 */
  displayName: string;
  /** 采样率 Hz */
  sampleRate: number;
  /** 声道数 */
  channels: number;
  /** 比特率 bps */
  bitrate: number;
  /** MIME 类型 */
  mime: string;
}

/** 存储操作结果 */
export interface StorageWriteResult {
  /** 写入后的条目地址 */
  uri: string;
  /** 字节大小 */
  size: number;
}

/** 存储目录插件接口，对应原生 SplayerStorage */
export interface SplayerStoragePlugin {
  /** 拉起系统目录选择器，结果持久化为可读写授权 */
  pickDirectory: () => Promise<PickedDirectory>;
  /** 申请旧系统写公共目录所需的权限，调用方在写 public 目录前先调用一次 */
  ensureStorageAccess: () => Promise<{ granted: boolean }>;
  /** 读取存储根信息 */
  describe: (options: { uri: string }) => Promise<StorageDirInfo>;
  /** 列出目录的一层子项 */
  list: (options: { uri: string; relativePath?: string }) => Promise<{ entries: StorageEntry[] }>;
  /** 判断条目是否存在 */
  exists: (options: {
    uri: string;
    relativePath: string;
  }) => Promise<{ exists: boolean; isDirectory: boolean }>;
  /** 解析相对路径指向的条目，缺失时返回空对象 */
  resolve: (options: { uri: string; relativePath: string }) => Promise<Partial<StorageEntry>>;
  /** 创建目录 */
  mkdir: (options: {
    uri: string;
    relativePath: string;
  }) => Promise<{ uri: string; created: boolean }>;
  /** 写入文本文件 */
  writeText: (options: {
    uri: string;
    relativePath: string;
    text: string;
    mime?: string;
  }) => Promise<StorageWriteResult>;
  /** 读取文本文件 */
  readText: (options: { uri: string; relativePath: string }) => Promise<{ text: string }>;
  /** 把应用目录内的文件复制到存储根 */
  copyFromPath: (options: {
    uri: string;
    relativePath: string;
    sourcePath: string;
    mime?: string;
  }) => Promise<StorageWriteResult>;
  /** 把存储根内的文件复制到应用目录 */
  copyToPath: (options: {
    uri: string;
    relativePath: string;
    destPath: string;
  }) => Promise<{ path: string; size: number }>;
  /** 删除条目，目录递归删除 */
  remove: (options: { uri: string; relativePath: string }) => Promise<{ removed: boolean }>;
  /** 统计目录占用 */
  statDir: (options: {
    uri: string;
    relativePath?: string;
  }) => Promise<{ bytes: number; files: number }>;
  /** 清空目录下的子项，保留目录本身 */
  clearDir: (options: { uri: string; relativePath?: string }) => Promise<{ removed: number }>;
  /** 读取音频标签与音频参数 */
  probeAudio: (options: { uri: string }) => Promise<StorageAudioDetails>;
  /** 用系统应用打开目录或文件，失败时返回 false */
  openPath: (options: { uri?: string; path?: string }) => Promise<{ opened: boolean }>;
}

/** 原生存储目录插件，替代桌面端的系统文件对话框与目录访问 */
export const storagePlugin = registerNativePlugin<SplayerStoragePlugin>("SplayerStorage");
