/**
 * Android 评论适配器
 *
 * Android 端没有主进程，评论由渲染层直连网易云 eapi 通道；插件宿主目前只注册了 musicSearch
 * 处理器，没有 musicComment，所以只登记网易云内置源，QQ 音乐与酷狗的评论能力尚未移植
 */

import type {
  CommentSource,
  CommentsApi,
  MusicCommentQuery,
  MusicCommentResponse,
} from "@shared/types/comment";
import { PLATFORM_SHORT_NAME } from "@shared/types/platform";
import i18n from "@/i18n";
import { fetchNeteaseComments } from "./netease";
import { NETEASE_COMMENT_SOURCE_ID, planCommentQuery } from "./query";

/** 可用的评论源 */
const SOURCES: CommentSource[] = [
  {
    id: NETEASE_COMMENT_SOURCE_ID,
    name: PLATFORM_SHORT_NAME.netease,
    kind: "builtin",
    platform: "netease",
  },
];

/**
 * 创建评论适配器
 * @returns 评论 API
 */
export const createCommentsApi = (): CommentsApi => ({
  sources: async () => SOURCES,
  get: async (query: MusicCommentQuery): Promise<MusicCommentResponse> => {
    if (query.sourceId !== NETEASE_COMMENT_SOURCE_ID) {
      return { ok: false, error: i18n.global.t("comments.unsupported") };
    }
    try {
      return { ok: true, data: await fetchNeteaseComments(query.track, planCommentQuery(query)) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
});
