import { registerNativePlugin } from "../native";

/** 偏好键值快照，值为已序列化字符串 */
export type PrefSnapshot = Record<string, string>;

/** 原生文件与偏好存储插件接口 */
export interface SplayerStorePlugin {
  /** 读取全部偏好 */
  getPrefs: () => Promise<{ values: PrefSnapshot }>;
  /** 写入单个偏好 */
  setPref: (options: { key: string; value: string }) => Promise<void>;
  /** 批量写入偏好 */
  setPrefs: (options: { values: PrefSnapshot }) => Promise<void>;
  /** 删除单个偏好 */
  removePref: (options: { key: string }) => Promise<void>;

  /** 读取文本文件 */
  readText: (options: { path: string }) => Promise<{ text: string }>;
  /** 写入文本文件，返回文件大小 */
  writeText: (options: { path: string; text: string }) => Promise<{ size: number }>;
  /** 判断文件是否存在 */
  exists: (options: { path: string }) => Promise<{ exists: boolean }>;
  /** 删除文件或目录 */
  remove: (options: { path: string }) => Promise<void>;
  /** 列出目录内容 */
  list: (options: { path: string }) => Promise<{ entries: FileEntryInfo[] }>;
  /** 创建目录 */
  mkdir: (options: { path: string }) => Promise<void>;
  /** 统计目录占用，字节为单位 */
  statDir: (options: { path: string }) => Promise<{ bytes: number; files: number }>;

  /** 把元信息与封面写入音频文件标签 */
  writeTags: (options: TagWriteOptions) => Promise<TagWriteResult>;

  /** 应用私有根目录与应用数据根目录 */
  getPaths: () => Promise<AppPaths>;

  /** 结束 Activity，供系统返回键在根页面时退出应用 */
  exitApp: () => Promise<void>;
  /** 读取系统栏安全区，单位 dp */
  getInsets: () => Promise<{ top: number; bottom: number }>;

  /** 查询通知权限是否可用，不弹系统弹框 */
  checkNotificationPermission: () => Promise<{ granted: boolean }>;
  /** 申请通知权限，弹框结束后返回最新状态 */
  requestNotificationPermission: () => Promise<{ granted: boolean }>;
}

/** 写标签选项，缺省字段不写入 */
export interface TagWriteOptions {
  /** 音频文件路径，必须位于应用私有目录或缓存目录 */
  path: string;
  /** 标题 */
  title?: string;
  /** 歌手 */
  artist?: string;
  /** 专辑 */
  album?: string;
  /** 专辑歌手 */
  albumArtist?: string;
  /** 发行年份 */
  year?: number;
  /** 流派 */
  genre?: string;
  /** 曲目序号 */
  trackNumber?: number;
  /** 唱片序号 */
  discNumber?: number;
  /** 歌词文本 */
  lyrics?: string;
  /** 封面图片路径，只接受 JPEG/PNG，缺失时仅写文本标签 */
  coverPath?: string;
}

/** 写标签结果 */
export interface TagWriteResult {
  /** 是否写入成功 */
  ok: boolean;
  /** 识别到的容器：mp3 / flac / mp4，未识别时为 unknown */
  container: string;
  /** 容器不支持而跳过，文件保持原样 */
  skipped: boolean;
  /** 失败原因，成功时为空串 */
  message: string;
}

/** 目录项信息 */
export interface FileEntryInfo {
  /** 完整路径 */
  path: string;
  /** 文件名 */
  name: string;
  /** 是否目录 */
  isDirectory: boolean;
  /** 字节大小 */
  size: number;
  /** 修改时间毫秒 */
  modifiedAt: number;
}

/** 应用目录布局 */
export interface AppPaths {
  /** 应用私有目录，对应桌面 userData/app-data */
  data: string;
  /** 缓存目录 */
  cache: string;
  /** 日志目录 */
  logs: string;
  /** 数据库目录 */
  database: string;
}

/** 原生存储插件，替代主进程的 electron-store 与路径工具 */
export const storePlugin = registerNativePlugin<SplayerStorePlugin>("SplayerStore");

/**
 * 在数据目录中拼接路径
 * @param paths - 目录布局
 * @param segments - 路径片段
 * @returns 拼接后的完整路径
 */
export const joinPath = (paths: AppPaths, ...segments: string[]): string =>
  [paths.data.replace(/\/+$/, ""), ...segments.map((segment) => segment.replace(/^\/+/, ""))].join(
    "/",
  );
