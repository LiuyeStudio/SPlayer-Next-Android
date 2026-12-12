/**
 * 评论相关接口
 */

import type { NeteaseModule, Query } from "../types";
import { numberParam, stringParam } from "../types";

/** 歌曲评论的资源类型前缀，与主进程 comment_music 端点保持一致 */
const SONG_RESOURCE_TYPE = "R_SO_4_";

/**
 * 构建评论接口的公共参数
 * @param query - id / limit / offset / before
 * @returns 评论接口参数
 */
const commentParams = (query: Query): Record<string, unknown> => ({
  rid: stringParam(query.id),
  limit: numberParam(query.limit, 20),
  offset: numberParam(query.offset, 0),
  beforeTime: numberParam(query.before, 0),
});

/**
 * 最新评论
 * @param query - id / limit / offset
 * @param request - 请求函数
 * @returns 评论分页
 */
const commentMusic: NeteaseModule = (query, request) =>
  request(
    `/api/v1/resource/comments/${SONG_RESOURCE_TYPE}${stringParam(query.id)}`,
    commentParams(query),
    { crypto: "weapi" },
  );

/**
 * 热门评论
 * @param query - id / type / limit / offset
 * @param request - 请求函数
 * @returns 热门评论分页
 */
const commentHot: NeteaseModule = (query, request) =>
  request(
    `/api/v1/resource/hotcomments/${stringParam(query.type, SONG_RESOURCE_TYPE)}${stringParam(query.id)}`,
    commentParams(query),
    { crypto: "weapi" },
  );

/** 评论相关接口表 */
export const commentModules: Record<string, NeteaseModule> = {
  comment_music: commentMusic,
  comment_hot: commentHot,
};
