/**
 * 酷我接口名到实现的映射
 *
 * 只覆盖渲染层实际调用的接口，未注册的名字直接报错，
 * 与网易云的 api.ts 保持同一种失败语义
 */

import { kwSearch } from "./endpoints/search";
import { kwSongUrl } from "./endpoints/songUrl";
import type { PlatformModule, PlatformResponse } from "../http";

/** 全部已实现接口 */
const modules: Record<string, PlatformModule> = {
  search: kwSearch,
  song_url: kwSongUrl,
};

/**
 * 调用酷我接口
 * @param name - 接口名
 * @param params - 接口参数
 * @returns 状态码与响应体
 */
export const callKuwo = async (
  name: string,
  params: Record<string, unknown> = {},
): Promise<PlatformResponse> => {
  const module = Object.prototype.hasOwnProperty.call(modules, name) ? modules[name] : undefined;
  if (!module) throw new Error(`Android 暂不支持该接口：${name}`);
  return module(params);
};
