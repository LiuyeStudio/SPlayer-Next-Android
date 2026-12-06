import type { Album, Artist, Playlist, Track } from "@shared/types/player";
import type {
  StreamingListParams,
  StreamingPingResult,
  StreamingRuntimeConfig,
  StreamingSearchResult,
} from "@shared/types/streaming";

/** 旧歌词端点需要的歌曲信息 */
export interface StreamingLyricHint {
  /** 歌手名 */
  artist?: string;
  /** 歌名 */
  title?: string;
}

/** 播放上报事件，与桌面主进程的播放会话状态机保持一致 */
export interface StreamingPlaybackReport {
  /** 服务端要求的事件原因 */
  reason?: "TimeUpdate" | "Pause" | "Unpause";
  /** 会话事件 */
  event: "start" | "progress" | "stop" | "scrobble";
  /** 服务端歌曲 ID */
  trackId: string;
  /** 本次播放的独立会话 ID */
  sessionId: string;
  /** 服务端媒体源 ID，Jellyfin / Emby 需要回传 */
  mediaSourceId?: string;
  /** 当前播放位置，毫秒 */
  positionMs: number;
  /** 是否暂停 */
  paused: boolean;
  /** 开始播放的时间戳，毫秒 */
  startedAt: number;
}

/** 播放地址与需要透传给播放器的请求头 */
export interface StreamingPlaybackSource {
  /** 真实音频地址 */
  url: string;
  /** ExoPlayer 请求该地址时需要携带的请求头 */
  headers: Record<string, string>;
  /** 服务端媒体源 ID，上报播放进度时使用 */
  mediaSourceId?: string;
  /** 本次播放的独立会话 ID，上报播放进度时必须带回 */
  sessionId?: string;
}

/** Jellyfin / Emby 登录会话，Subsonic 家族使用查询参数鉴权因此为空对象 */
export interface StreamingAuthSession {
  /** 会话令牌 */
  accessToken?: string;
  /** 用户 ID */
  userId?: string;
}

/**
 * 流媒体协议适配器
 *
 * 与桌面主进程的适配器契约一致，只保留纯协议逻辑，
 * HTTP 全部经由原生插件转发，因此不含任何 Node 能力依赖
 */
export interface StreamingAdapter {
  /**
   * 读取原始文件下载地址
   * @param config - 已鉴权配置
   * @param trackId - 服务端歌曲 ID
   * @returns 原文件地址
   */
  getDownloadUrl: (config: StreamingRuntimeConfig, trackId: string) => Promise<string>;

  /**
   * 按协议能力遍历全部歌曲，未实现时由调用方回退到分页列表
   * @param config - 已鉴权配置
   * @returns 歌曲分页
   */
  scanSongs?: (config: StreamingRuntimeConfig) => AsyncGenerator<Track[], void, unknown>;

  /**
   * 读取服务端收藏状态
   * @param config - 已鉴权配置
   * @param trackId - 服务端歌曲 ID
   * @returns 收藏状态
   */
  getFavorite: (config: StreamingRuntimeConfig, trackId: string) => Promise<boolean>;

  /**
   * 写入服务端收藏状态并返回权威结果
   * @param config - 已鉴权配置
   * @param trackId - 服务端歌曲 ID
   * @param favorite - 目标状态
   * @returns 服务端确认的状态
   */
  setFavorite: (
    config: StreamingRuntimeConfig,
    trackId: string,
    favorite: boolean,
  ) => Promise<boolean>;

  /**
   * 准备本次播放的音频地址
   * @param config - 已鉴权配置
   * @param trackId - 服务端歌曲 ID
   * @param sessionId - 本次播放的会话 ID
   * @returns 播放地址与媒体源 ID
   */
  preparePlayback: (
    config: StreamingRuntimeConfig,
    trackId: string,
    sessionId: string,
  ) => Promise<Omit<StreamingPlaybackSource, "headers">>;

  /**
   * 上报播放开始、进度或停止
   * @param config - 已鉴权配置
   * @param report - 当前会话事件
   */
  reportPlayback: (
    config: StreamingRuntimeConfig,
    report: StreamingPlaybackReport,
  ) => Promise<void>;

  /**
   * 检查服务器连通性
   * @param config - 已鉴权配置
   * @returns 连通性结果
   */
  ping: (config: StreamingRuntimeConfig) => Promise<StreamingPingResult>;

  /**
   * 分页读取歌曲
   * @param config - 已鉴权配置
   * @param params - 分页参数
   * @returns 歌曲列表
   */
  listSongs: (config: StreamingRuntimeConfig, params?: StreamingListParams) => Promise<Track[]>;

  /**
   * 分页读取专辑
   * @param config - 已鉴权配置
   * @param params - 分页参数
   * @returns 专辑列表
   */
  listAlbums: (config: StreamingRuntimeConfig, params?: StreamingListParams) => Promise<Album[]>;

  /**
   * 读取歌手
   * @param config - 已鉴权配置
   * @returns 歌手列表
   */
  listArtists: (config: StreamingRuntimeConfig) => Promise<Artist[]>;

  /**
   * 读取歌单
   * @param config - 已鉴权配置
   * @returns 歌单列表
   */
  listPlaylists: (config: StreamingRuntimeConfig) => Promise<Playlist[]>;

  /**
   * 读取专辑歌曲
   * @param config - 已鉴权配置
   * @param albumId - 服务端专辑 ID
   * @returns 专辑歌曲
   */
  getAlbumSongs: (config: StreamingRuntimeConfig, albumId: string) => Promise<Track[]>;

  /**
   * 读取歌单歌曲
   * @param config - 已鉴权配置
   * @param playlistId - 服务端歌单 ID
   * @returns 歌单歌曲
   */
  getPlaylistSongs: (config: StreamingRuntimeConfig, playlistId: string) => Promise<Track[]>;

  /**
   * 读取歌手专辑
   * @param config - 已鉴权配置
   * @param artistId - 服务端歌手 ID
   * @returns 歌手专辑
   */
  getArtistAlbums: (config: StreamingRuntimeConfig, artistId: string) => Promise<Album[]>;

  /**
   * 读取歌手歌曲
   * @param config - 已鉴权配置
   * @param artistId - 服务端歌手 ID
   * @returns 歌手歌曲
   */
  getArtistSongs: (config: StreamingRuntimeConfig, artistId: string) => Promise<Track[]>;

  /**
   * 生成真实播放地址
   * @param config - 已鉴权配置
   * @param trackId - 服务端歌曲 ID
   * @param playSessionId - 播放会话 ID
   * @returns 播放地址
   */
  getStreamUrl: (
    config: StreamingRuntimeConfig,
    trackId: string,
    playSessionId?: string,
  ) => Promise<string>;

  /**
   * 服务端搜索，未实现时由调用方回退到本地快照过滤
   * @param config - 已鉴权配置
   * @param query - 已裁剪的搜索词
   * @returns 聚合搜索结果
   */
  search?: (config: StreamingRuntimeConfig, query: string) => Promise<StreamingSearchResult>;

  /**
   * 读取歌词
   * @param config - 已鉴权配置
   * @param trackId - 服务端歌曲 ID
   * @param hint - 旧歌词端点使用的歌曲信息
   * @returns 原始歌词文本，无歌词时为 null
   */
  getLyrics: (
    config: StreamingRuntimeConfig,
    trackId: string,
    hint?: StreamingLyricHint,
  ) => Promise<string | null>;

  /**
   * 生成真实封面地址，供原生 HTTP 下载
   * @param config - 已鉴权配置
   * @param coverId - 服务端封面 ID
   * @param size - 目标尺寸
   * @param tag - 封面版本标识
   * @returns 真实封面地址
   */
  getCoverUrl: (
    config: StreamingRuntimeConfig,
    coverId: string,
    size: number,
    tag?: string,
  ) => Promise<string>;
}
