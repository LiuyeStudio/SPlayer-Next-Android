import type { LocationQuery, Router } from "vue-router";

/** 设置页返回按钮的去向：收起详情回分类列表、回退历史、没有历史时回首页 */
export type SettingsBackTarget = "categories" | "history" | "home";

/** 判定返回去向所需的页面状态 */
export interface SettingsBackInput {
  /** 窄屏下是否已展开某个分类详情 */
  detailOpen: boolean;
  /** 是否由外部直达某个分类进入设置 */
  enteredDirectly: boolean;
  /** 当前是否还有可回退的历史记录 */
  hasHistory: boolean;
}

/** 设置族路由名，这些页面之间互跳不算重新进入设置 */
const SETTINGS_ROUTES = new Set(["settings", "plugin-market"]);

/** 指向设置详情的查询参数，命中任意一个都说明不是从分类列表进来的 */
const DETAIL_QUERY_KEYS = ["category", "highlight"] as const;

/** 本次进入设置是否为外部直达详情，页内切换分类与返回插件市场都不改变它 */
let entryDirect = false;

/** 路由守卫是否已记录过入口方式，未记录时按地址参数判断 */
let entryTracked = false;

/**
 * 判断地址是否指向设置详情
 * @param query - 路由查询参数
 * @returns 带分类或高亮参数时为 true
 */
const hasDetailQuery = (query: LocationQuery): boolean =>
  DETAIL_QUERY_KEYS.some((key) => typeof query[key] === "string");

/**
 * 计算设置页返回按钮的去向
 * @param input - 判定所需的页面状态
 * @returns categories 收起详情回分类列表，history 回退到上一页，home 没有历史时回首页
 */
export const resolveSettingsBack = ({
  detailOpen,
  enteredDirectly,
  hasHistory,
}: SettingsBackInput): SettingsBackTarget => {
  // 从分类列表点进来的子设置只收起详情，直达分类时才是离开设置
  if (detailOpen && !enteredDirectly) return "categories";
  return hasHistory ? "history" : "home";
};

/**
 * 读取本次进入设置的方式
 * @param query - 设置页当前的查询参数
 * @returns 由外部直达某个分类时为 true
 */
export const isSettingsEnteredDirectly = (query: LocationQuery): boolean =>
  entryTracked ? entryDirect : hasDetailQuery(query);

/**
 * 跟随路由记录每次进入设置时的入口方式
 * @param router - 应用路由实例
 */
export const trackSettingsEntry = (router: Router): void => {
  router.beforeEach((to, from) => {
    if (to.name !== "settings") return;
    if (typeof from.name === "string" && SETTINGS_ROUTES.has(from.name)) return;
    entryTracked = true;
    entryDirect = hasDetailQuery(to.query);
  });
};
