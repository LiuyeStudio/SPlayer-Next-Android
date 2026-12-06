import type { StreamingRuntimeConfig, StreamingServerType } from "@shared/types/streaming";
import { embyAdapter, authenticateEmby } from "./emby";
import { authenticateJellyfinFamily, jellyfinAdapter } from "./jellyfin";
import { subsonicAdapter } from "./subsonic";
import type { StreamingAdapter, StreamingAuthSession } from "./types";

export type {
  StreamingAdapter,
  StreamingAuthSession,
  StreamingLyricHint,
  StreamingPlaybackReport,
  StreamingPlaybackSource,
} from "./types";
export {
  hydrateStreamingCovers,
  parseStreamingCoverUrl,
  resolveStreamingCover,
  streamingCoverUrl,
} from "./covers";
export {
  classifyStreamingError,
  isStreamingAuthError,
  isUnsupportedEndpoint,
  StreamingRequestError,
  streamingErrorMessage,
} from "./errors";
export { subsonicAdapter } from "./subsonic";
export { jellyfinAdapter } from "./jellyfin";
export { embyAdapter } from "./emby";

/** 共用 Subsonic 协议的服务器类型，差异仅存在于界面展示 */
export const SUBSONIC_SERVER_TYPES: ReadonlySet<StreamingServerType> = new Set<StreamingServerType>(
  ["subsonic", "navidrome", "opensubsonic", "airsonic", "gonic", "lms"],
);

/**
 * 按服务器类型选择协议实现
 * @param type - 服务器类型
 * @returns 协议适配器
 */
export const resolveStreamingAdapter = (type: StreamingServerType): StreamingAdapter => {
  if (SUBSONIC_SERVER_TYPES.has(type)) return subsonicAdapter;
  if (type === "jellyfin") return jellyfinAdapter;
  if (type === "emby") return embyAdapter;
  throw new Error(`不支持的服务器类型: ${type}`);
};

/**
 * 登录远程服务器取得内存会话
 * @param config - 含明文密码的运行时配置
 * @returns 访问令牌与用户 ID，Subsonic 家族不需要
 */
export const authenticateStreamingServer = async (
  config: StreamingRuntimeConfig,
): Promise<StreamingAuthSession> => {
  if (SUBSONIC_SERVER_TYPES.has(config.type)) return {};
  return config.type === "emby" ? authenticateEmby(config) : authenticateJellyfinFamily(config);
};

/**
 * 判断服务器是否需要先登录再访问媒体
 * @param type - 服务器类型
 * @returns 是否需要令牌
 */
export const requiresStreamingToken = (type: StreamingServerType): boolean =>
  !SUBSONIC_SERVER_TYPES.has(type);
