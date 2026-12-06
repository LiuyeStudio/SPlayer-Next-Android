/** 渲染层可见的完整 API 形状，沿用 preload 的全局声明 */
export type AppApi = Window["api"];

/** 系统能力分组 */
export type SystemApi = AppApi["system"];

/** 主题分组 */
export type ThemeApi = AppApi["theme"];

/** 缓存分组 */
export type CacheApi = AppApi["cache"];

/** 动态封面分组 */
export type MotionCoverApi = AppApi["motionCover"];
