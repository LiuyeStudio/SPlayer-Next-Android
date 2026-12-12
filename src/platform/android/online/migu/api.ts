/**
 * 咪咕接口名到实现的映射
 *
 * 取址接口（content/sub/listenSong.do）实测被服务端拒绝（businessCode 200002，
 * 缺 channel 时报参数校验失败），因此暂不实现 song_url，
 * 播放地址统一回落到 LX 生态的 mg 音源插件
 */

import { mgSearch } from "./endpoints/search";
import type { PlatformModule, PlatformResponse } from "../http";

/** 全部已实现接口 */
const modules: Record<string, PlatformModule> = {
  search: mgSearch,
};

/**
 * 调用咪咕接口
 * @param name - 接口名
 * @param params - 接口参数
 * @returns 状态码与响应体
 */
export const callMigu = async (
  name: string,
  params: Record<string, unknown> = {},
): Promise<PlatformResponse> => {
  const module = Object.prototype.hasOwnProperty.call(modules, name) ? modules[name] : undefined;
  if (!module) throw new Error(`Android 暂不支持该接口：${name}`);
  return module(params);
};
