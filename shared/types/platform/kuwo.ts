/** KW 接口归一化后供主进程与渲染层共用的数据结构 */
export type KwQuality = "128k" | "320k" | "flac" | "flac24bit";

/** KW 版权与付费信息 */
export interface KwPayInfo {
  /** 各场景的付费标识，song 为 1 表示单曲收费，album 为 1 表示数字专辑 */
  feeType?: { song?: string | number; vip?: string | number; album?: string | number };
  /** 付费类型，3 为会员 */
  paytype?: string | number;
  /** 是否禁止在线播放 */
  cannotOnlinePlay?: string | number;
}

/**
 * KW 搜索接口返回的歌曲条目
 * 字段名沿用接口的大写形式，避免在两端维护两份映射
 */
export interface KwRawSong {
  /** 形如 MUSIC_118990 */
  MUSICRID?: string;
  SONGNAME?: string;
  NAME?: string;
  /** 多歌手用 & 连接 */
  ARTIST?: string;
  ARTISTID?: string;
  ALBUM?: string;
  ALBUMID?: string;
  /** 专辑歌手，多数曲目与 ARTIST 相同 */
  AARTIST?: string;
  /** 时长，单位为秒 */
  DURATION?: string;
  /** 标准音质串，形如 level:p,bitrate:320,format:mp3,size:11.42Mb */
  MINFO?: string;
  /** 完整音质串，比 MINFO 多出无损与臻品档位 */
  N_MINFO?: string;
  /** 封面相对路径，形如 120/s4s11/89/774616642.jpg */
  web_albumpic_short?: string;
  payInfo?: KwPayInfo;
}

/** KW 搜索接口顶层响应 */
export interface KwSearchResponse {
  /** 命中总数，字符串形式 */
  TOTAL?: string;
  /** 本次返回条数，非数字说明请求被风控 */
  SHOW?: string;
  abslist?: KwRawSong[];
}

/** 从音质串解析出的单个档位 */
export interface KwQualityEntry {
  type: KwQuality;
  /** 码率，单位 bps */
  bitRate: number;
  codec: string;
  /** 文件大小，单位字节，解析不到时缺省 */
  fileSize?: number;
}
