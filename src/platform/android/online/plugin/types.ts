/**
 * 插件驱动平台的公共类型
 *
 * QQ 音乐与酷狗没有可用的官方接口，渲染层请求统一映射到音源插件的
 * musicSearch / musicUrl 动作
 */

/** 走插件实现的在线平台 */
export type PluginPlatform = "qqmusic" | "kugou";

/** 平台展示名，用于拼装失败提示 */
export const PLUGIN_PLATFORM_LABEL: Record<PluginPlatform, string> = {
  qqmusic: "QQ 音乐",
  kugou: "酷狗音乐",
};

/**
 * 平台在插件侧的音源键，按优先级排列
 *
 * 通用插件习惯用 qq / kugou，LX 音源脚本沿用 tx / kg
 */
export const PLUGIN_SOURCE_KEYS: Record<PluginPlatform, readonly string[]> = {
  qqmusic: ["qq", "tx"],
  kugou: ["kugou", "kg"],
};

/** 插件音源搜索返回的单个候选，extra 为插件自定义字段 */
export interface PluginSearchCandidate {
  id: string;
  name: string;
  singer?: string;
  album?: string;
  durationMs?: number;
  cover?: string;
  extra?: Record<string, unknown>;
}

/** 单个接口的响应，成功与失败都只带状态码与响应体 */
export interface PluginPlatformResponse {
  status: number;
  body: unknown;
}
