import { registerNativePlugin, subscribeNativeEvent } from "../native";

/** 原生播放状态 */
export type NativePlaybackState = "idle" | "buffering" | "playing" | "paused" | "stopped";

/** 原生播放器快照 */
export interface NativePlayerStatus {
  /** 播放状态 */
  state: NativePlaybackState;
  /** 当前位置毫秒 */
  position: number;
  /** 总时长毫秒，未知为 0 */
  duration: number;
  /** 音量 0-1 */
  volume: number;
  /** 当前曲目的 mediaId，用于丢弃过期事件 */
  token: string;
}

/** 载入参数 */
export interface NativeLoadOptions {
  /** 播放地址，支持本地文件路径与 http(s) */
  url: string;
  /** 请求头，流媒体鉴权需要 */
  headers?: Record<string, string>;
  /** 载入后是否立即播放 */
  autoPlay?: boolean;
  /** 曲目令牌，事件回传用于竞态保护 */
  token: string;
}

/** 载入结果 */
export interface NativeLoadResult {
  /** 解析出的时长毫秒 */
  duration: number;
  /** 音频编码信息，未知时为空串 */
  format: string;
  /** 采样率 */
  sampleRate: number;
}

/** 内嵌元数据 */
export interface NativeTrackMeta {
  /** 标题 */
  title: string;
  /** 艺术家 */
  artist: string;
  /** 专辑 */
  album: string;
  /** 内嵌歌词，不存在为空串 */
  lyrics: string;
  /** 封面文件路径，不存在为 null */
  coverPath: string | null;
  /** 时长毫秒 */
  duration: number;
  /** 位深 */
  bitDepth: number;
  /** 采样率 */
  sampleRate: number;
  /** 比特率 */
  bitrate: number;
}

/** 均衡器设置 */
export interface NativeEqualizerSettings {
  /** 是否启用 */
  enabled: boolean;
  /** 各频段增益 dB，长度 10 */
  bands: number[];
  /** 前置增益 dB */
  preamp: number;
}

/** 系统媒体信息，供通知栏与锁屏使用 */
export interface NativeNowPlayingInfo {
  /** 曲目标题 */
  title: string;
  /** 艺术家 */
  artist: string;
  /** 专辑名 */
  album: string;
  /** 封面文件路径 */
  coverPath: string | null;
  /** 远程封面地址，本地曲目为 null */
  coverUrl?: string | null;
  /** 时长毫秒 */
  duration: number;
  /** 是否可上一首 */
  hasPrev: boolean;
  /** 是否可下一首 */
  hasNext: boolean;
  /** 是否已喜欢 */
  liked: boolean;
}

/** 原生播放器插件，底层为 Media3 ExoPlayer + MediaSessionService */
export interface SplayerPlayerPlugin {
  /** 载入曲目 */
  load: (options: NativeLoadOptions) => Promise<NativeLoadResult>;
  /** 开始或继续播放 */
  play: () => Promise<void>;
  /** 暂停 */
  pause: () => Promise<void>;
  /** 停止并释放当前曲目 */
  stop: () => Promise<void>;
  /** 跳转到指定毫秒 */
  seek: (options: { position: number }) => Promise<void>;
  /** 设置音量 0-1 */
  setVolume: (options: { volume: number }) => Promise<void>;
  /** 设置播放速度 */
  setSpeed: (options: { speed: number }) => Promise<void>;
  /** 读取当前快照 */
  getStatus: () => Promise<NativePlayerStatus>;
  /** 开关频谱采集 */
  setFftEnabled: (options: { enabled: boolean }) => Promise<void>;
  /** 更新均衡器 */
  setEqualizer: (options: NativeEqualizerSettings) => Promise<void>;
  /** 更新系统媒体信息 */
  updateNowPlaying: (options: NativeNowPlayingInfo) => Promise<void>;
  /** 更新通知栏歌词行 */
  setNotificationLyric: (options: {
    line: string;
    next: string;
    asTitle?: boolean;
  }) => Promise<void>;
  /** 读取音频文件内嵌元数据与封面 */
  extractMetadata: (options: {
    url: string;
    headers?: Record<string, string>;
  }) => Promise<NativeTrackMeta>;
}

/** 原生播放器代理 */
export const playerPlugin = registerNativePlugin<SplayerPlayerPlugin>("SplayerPlayer");

/**
 * 订阅原生播放器事件
 * @param eventName - 事件名，取值 stateChanged / position / ended / error / fftData
 * @param handler - 事件处理
 * @returns 退订函数
 */
export const onPlayerEvent = <T>(eventName: string, handler: (payload: T) => void): (() => void) =>
  subscribeNativeEvent<T>(playerPlugin as unknown as { addListener: never }, eventName, handler);
