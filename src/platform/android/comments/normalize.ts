/**
 * 网易云评论归一化
 *
 * 移植自桌面端 `electron/main/services/comments/data.ts`：主进程会把接口返回的原始评论转成
 * 通用的 MusicCommentItem，Android 端没有主进程，同样的转换放在渲染层做
 */

import type { CommentTab, MusicCommentItem, MusicCommentPage } from "@shared/types/comment";
import { isRecord } from "../online/netease/types";

/** 评论用户 */
interface NeteaseUser {
  userId?: string | number;
  nickname?: string;
  avatarUrl?: string;
}

/** 评论项，只声明归一化用到的字段 */
interface NeteaseComment {
  commentId?: string | number;
  beRepliedCommentId?: string | number;
  content?: string;
  time?: number;
  likedCount?: number;
  ipLocation?: { location?: string };
  user?: NeteaseUser;
  beReplied?: NeteaseComment[];
  replyCount?: number;
}

/**
 * 把接口 id 转成字符串
 * @param value - 原始 id
 * @returns 字符串 id，缺失时为空串
 */
const toStringId = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  return "";
};

/**
 * 取可选字符串并去掉首尾空白
 * @param value - 原始值
 * @returns 去空白后的文本，空内容时为 undefined
 */
const optionalString = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text || undefined;
};

/**
 * 收窄响应里的对象
 *
 * 接口返回的是原始 JSON，这里只判断是不是对象，字段取值交给归一化函数兜底
 * @param value - 原始 JSON 值
 * @returns 命中时按评论项结构使用
 */
const isNeteaseComment = (value: unknown): value is NeteaseComment => isRecord(value);

/**
 * 归一化单条评论
 * @param raw - 网易云原始评论
 * @returns 通用评论条目，缺 id 或正文时为 null
 */
export const normalizeNeteaseComment = (raw: NeteaseComment): MusicCommentItem | null => {
  const id = toStringId(raw.commentId ?? raw.beRepliedCommentId);
  const text = optionalString(raw.content);
  if (!id || !text) return null;

  const reply = (raw.beReplied ?? [])
    .filter(isNeteaseComment)
    .map(normalizeNeteaseComment)
    .filter((item): item is MusicCommentItem => item !== null);

  const item: MusicCommentItem = { id, userName: optionalString(raw.user?.nickname) ?? "", text };
  const userId = toStringId(raw.user?.userId);
  if (userId) item.userId = userId;
  const avatar = optionalString(raw.user?.avatarUrl);
  if (avatar) item.avatar = avatar;
  if (typeof raw.time === "number") item.time = raw.time;
  const location = optionalString(raw.ipLocation?.location);
  if (location) item.location = location;
  if (typeof raw.likedCount === "number") item.likedCount = raw.likedCount;
  if (typeof raw.replyCount === "number") item.replyTotal = raw.replyCount;
  if (reply.length) item.reply = reply;
  return item;
};

/**
 * 归一化一页评论
 *
 * 热门与最新评论的字段位置不同：热门在 hotComments，最新在 comments，
 * 部分端点会把结果再包一层 data
 * @param body - 接口响应体
 * @param type - 评论分类
 * @param page - 当前页码
 * @param limit - 每页条数
 * @returns 通用评论分页
 */
export const normalizeNeteaseCommentPage = (
  body: Record<string, unknown>,
  type: CommentTab,
  page: number,
  limit: number,
): MusicCommentPage => {
  const data = isRecord(body.data) ? body.data : undefined;
  const rawList =
    type === "hot" ? (body.hotComments ?? data?.comments) : (body.comments ?? data?.comments);
  const list = (Array.isArray(rawList) ? rawList : [])
    .filter(isNeteaseComment)
    .map(normalizeNeteaseComment)
    .filter((item): item is MusicCommentItem => item !== null);

  const total =
    typeof body.total === "number"
      ? body.total
      : typeof data?.totalCount === "number"
        ? data.totalCount
        : list.length;

  return { list, total, page, limit };
};
