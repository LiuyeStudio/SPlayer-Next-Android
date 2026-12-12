import type { Router } from "vue-router";

declare module "vue-router" {
  interface RouteMeta {
    /** 页面内容离开登录态即不可用，未登录时不展示导航入口 */
    requiresLogin?: boolean;
  }
}

/**
 * 目标路径是否指向仅登录态可用的页面
 *
 * 导航入口只认路由 meta，避免各组件各自维护一份需要登录的路径清单
 * @param router - 应用路由实例
 * @param path - 导航入口指向的路径，支持带参数的详情页
 * @returns 该路由及其父级标记了 requiresLogin 时返回 true，未命中的路径返回 false
 */
export const isLoginGatedPath = (router: Router, path: string): boolean =>
  router.resolve(path).meta.requiresLogin === true;
