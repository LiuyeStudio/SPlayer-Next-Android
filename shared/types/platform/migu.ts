/** MG 接口归一化后供主进程与渲染层共用的数据结构 */
export type MgQuality = "128k" | "320k" | "flac" | "flac24bit";

/** MG 音频格式条目，formatType 为 PQ / HQ / SQ / ZQ24 / AV3A */
export interface MgAudioFormat {
  formatType?: string;
  /** 安卓侧文件大小，单位为字节 */
  asize?: string;
  /** iOS 侧文件大小，单位为字节 */
  isize?: string;
  /** 版权限制标签，含 vip 时表示会员专享 */
  showTags?: string[];
}

/** MG 歌手 */
export interface MgSinger {
  id?: string;
  name?: string;
  img?: string;
}

/** MG 搜索接口返回的歌曲条目 */
export interface MgRawSong {
  songId?: string;
  /** 版权方 id，取址与音质判断都以它为准 */
  copyrightId?: string;
  name?: string;
  songName?: string;
  album?: string;
  albumId?: string;
  /** 时长，单位为秒 */
  duration?: number;
  /** lrc 歌词地址，部分曲目只有 lrcUrl 字段 */
  lrcUrl?: string;
  lyricUrl?: string;
  mrcurl?: string;
  trcUrl?: string;
  /** 封面，可能是 /data/oss/resource 开头的相对路径 */
  img1?: string;
  img2?: string;
  img3?: string;
  singerList?: MgSinger[];
  audioFormats?: MgAudioFormat[];
  copyrightType?: number;
  restrictType?: number;
  /** 曲目标签，含 vip 表示会员专享 */
  showTags?: string[];
  downloadTags?: string[];
}

/** MG 搜索接口顶层响应，resultList 是按内容类型分组后的二维数组 */
export interface MgSearchResponse {
  /** 成功为 000000 */
  code?: string;
  info?: string;
  songResultData?: {
    totalCount?: string;
    resultList?: MgRawSong[][];
  };
}
