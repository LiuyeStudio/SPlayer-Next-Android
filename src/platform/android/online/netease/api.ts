/**
 * 接口名到实现的映射表
 *
 * 只覆盖渲染层实际调用的接口；未注册的名字一律返回「Android 暂不支持该接口」，
 * 与主进程 modules/index.ts 的别名规则保持一致（song_url_v1 / personal_fm_mode）
 */

import { albumModules } from "./endpoints/album";
import { artistModules } from "./endpoints/artist";
import { cloudModules } from "./endpoints/cloud";
import { commentModules } from "./endpoints/comment";
import { loginModules } from "./endpoints/login";
import { playlistModules } from "./endpoints/playlist";
import { recommendModules } from "./endpoints/recommend";
import { searchModules } from "./endpoints/search";
import { songModules } from "./endpoints/song";
import { userModules } from "./endpoints/user";
import { request } from "./transport";
import type { NeteaseModule, NeteaseResponse } from "./types";

/** 全部已实现接口 */
const modules: Record<string, NeteaseModule> = {
  ...loginModules,
  ...userModules,
  ...songModules,
  ...searchModules,
  ...playlistModules,
  ...albumModules,
  ...artistModules,
  ...cloudModules,
  ...recommendModules,
  ...commentModules,
};

/**
 * 调用网易云接口
 * @param name - 接口名，也接受 /api/ 开头的原始路径
 * @param params - 接口参数
 * @returns 状态码与响应体
 */
export const callNetease = async (
  name: string,
  params: Record<string, unknown> = {},
): Promise<NeteaseResponse> => {
  const module = Object.prototype.hasOwnProperty.call(modules, name) ? modules[name] : undefined;
  if (!module) {
    if (name.startsWith("/api/")) {
      return request(name, params);
    }
    throw new Error(`Android 暂不支持该接口：${name}`);
  }
  return module(params, request);
};
