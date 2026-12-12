import type { PluginAction, SourceCapability } from "@shared/types/plugin";

/** 搜索对应的插件动作名，宿主侧判定能力时以此为准 */
const SEARCH_ACTION: PluginAction = "musicSearch";

/**
 * 判断音源是否声明了搜索能力
 * @param capability - 插件为该音源上报的能力声明，缺省视为未声明
 * @returns 声明了 musicSearch 动作为 true
 */
export const supportsSearch = (capability?: SourceCapability | null): boolean =>
  Boolean(capability?.actions?.includes(SEARCH_ACTION));
