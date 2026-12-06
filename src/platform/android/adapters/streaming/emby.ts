import type { StreamingAdapter } from "./types";
import { authenticateJellyfinFamily, createJellyfinFamilyAdapter } from "./jellyfin";

/**
 * Emby 与 Jellyfin 共用一套协议实现
 *
 * 差异集中在条目路径（`Users/{userId}/Items`）、收藏参数名与 ApiKey 参数大小写上
 */
export const embyAdapter: StreamingAdapter = createJellyfinFamilyAdapter("emby");

/**
 * 使用 Emby 账号密码登录
 * @param config - 服务器配置
 * @returns 访问令牌与用户 ID
 */
export const authenticateEmby = authenticateJellyfinFamily;
