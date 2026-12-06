import { registerNativePlugin, subscribeNativeEvent } from "../native";

/** MediaStore 扫描出的曲目 */
export interface NativeMediaTrack {
  /** content:// 或文件绝对路径 */
  uri: string;
  /** 标题 */
  title: string;
  /** 艺术家，多值以分隔符连接 */
  artist: string;
  /** 专辑名 */
  album: string;
  /** 专辑 ID，用于聚合封面 */
  albumId: string;
  /** 时长毫秒 */
  duration: number;
  /** 文件大小 */
  size: number;
  /** 修改时间毫秒 */
  dateModified: number;
  /** 采样率 */
  sampleRate: number;
  /** 声道数 */
  channels: number;
  /** 比特率 */
  bitrate: number;
  /** 相对路径 */
  relativePath: string;
  /** 文件显示名 */
  displayName: string;
  /** 是否在收藏目录 */
  isMusic: boolean;
}

/** 扫描结果 */
export interface NativeScanResult {
  /** 曲目 JSON 落盘路径，内容为 NativeMediaTrack 数组 */
  path: string;
  /** 曲目数量 */
  count: number;
}

/** 扫描进度事件 */
export interface NativeScanProgress {
  /** 当前阶段 */
  phase: "enumerating" | "metadata" | "done";
  /** 已处理数量 */
  current: number;
  /** 总数量 */
  total: number;
}

/** 原生曲库插件，负责 MediaStore 枚举与文件读取权限 */
export interface SplayerLibraryPlugin {
  /** 查询读取音频权限状态 */
  checkPermission: () => Promise<{ granted: boolean; partial: boolean }>;
  /** 申请读取音频权限 */
  requestPermission: () => Promise<{ granted: boolean; partial: boolean }>;
  /** 扫描设备音频，结果以 JSON 落盘 */
  scan: (options?: { refresh?: boolean }) => Promise<NativeScanResult>;
  /** 以临时文件形式打开外挂歌词文件 */
  pickLyricFile: () => Promise<{ path: string; text: string; name: string } | null>;
  /** 读取本地文件二进制并落盘供 WebView 播放，返回可播放地址 */
  materializeForPlayback: (options: { uri: string; token: string }) => Promise<{ url: string }>;
  /** 清理播放缓存目录 */
  clearPlaybackCache: () => Promise<{ bytes: number }>;
}

/** 原生曲库代理 */
export const libraryPlugin = registerNativePlugin<SplayerLibraryPlugin>("SplayerLibrary");

/**
 * 订阅扫描进度
 * @param handler - 进度处理
 * @returns 退订函数
 */
export const onScanProgress = (handler: (payload: NativeScanProgress) => void): (() => void) =>
  subscribeNativeEvent<NativeScanProgress>(
    libraryPlugin as unknown as { addListener: never },
    "scanProgress",
    handler,
  );

/** 专辑封面导出结果 */
export interface NativeAlbumCover {
  /** 封面文件绝对路径，专辑无封面时为 null */
  path: string | null;
}

/** 删除音频结果 */
export interface NativeDeleteResult {
  /** 是否真正删除了文件 */
  deleted: boolean;
  /** 失败原因，成功时缺省 */
  reason?: string;
}

/** SplayerLibrary 的扩展方法，声明合并进上面的插件接口 */
export interface SplayerLibraryPlugin {
  /** 把 MediaStore 专辑封面导出为缓存文件，供 WebView 渲染 */
  albumCover: (options: { albumId: string }) => Promise<NativeAlbumCover>;
  /** 经系统删除音频文件，需要 MediaStore 写权限或用户确认 */
  deleteAudio: (options: { uri: string }) => Promise<NativeDeleteResult>;
  /** 查找音频同目录的歌词文件，目录不可读时返回空列表 */
  findSidecarLyrics: (options: {
    uri: string;
  }) => Promise<{ items: { path: string; name: string }[] }>;
  /** 读取歌词文件文本，读取失败时返回空串 */
  readLyricText: (options: { uri: string }) => Promise<{ text: string }>;
}
