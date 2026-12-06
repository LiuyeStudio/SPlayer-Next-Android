import type { StreamingListParams } from "@shared/types/streaming";

/** 首页请求条数，服务端对小分页更稳定 */
const FIRST_PAGE_LIMIT = 100;
/** 后续分页条数，减少往返次数 */
const NEXT_PAGE_LIMIT = 500;

/**
 * 逐页读取完整列表
 *
 * 服务端分页上限各不相同，首页用小分页探测后放大，
 * 出现重复或缺失 ID 说明分页已错位，直接失败以保留旧媒体库
 * @param fetchPage - 单页请求
 * @param identify - 分页条目的唯一标识
 * @param signal - 取消信号
 * @returns 完整列表
 */
export const streamPages = async <T>(
  fetchPage: (params: StreamingListParams) => Promise<T[]>,
  identify: (item: T) => string | undefined,
  signal?: AbortSignal,
): Promise<T[]> => {
  const items: T[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let limit = FIRST_PAGE_LIMIT;
  for (;;) {
    signal?.throwIfAborted();
    const page = await fetchPage({ offset, limit });
    if (!page.length) break;
    for (const item of page) {
      const id = identify(item);
      if (!id || seen.has(id)) throw new Error("服务器分页出现重复或缺少 ID，已保留旧媒体库");
      seen.add(id);
      items.push(item);
    }
    offset += page.length;
    limit = NEXT_PAGE_LIMIT;
  }
  return items;
};
