/** 提示与进度条上沿的间距，让提示贴近进度条又不压住它 */
const TOAST_PROGRESS_GAP = 10;

/** 尚未测量到进度条时的兜底高度，取播放页底栏的 5rem，让提示与播放页处在同一档 */
const DEFAULT_PROGRESS_HEIGHT = 80;

/**
 * 计算提示容器距视口底部的偏移
 *
 * 全 App 只有这一档位置：无论列表页还是播放页，提示都让开播放页进度条，
 * 这样收起或展开全屏时提示不会跟着上下跳
 * @param progress - 进度条上沿到视口底部的像素值，null 表示还没有测量到进度条
 * @returns 提示容器距视口底部的像素值
 */
export const resolveToastBottom = (progress: number | null): number =>
  (progress ?? DEFAULT_PROGRESS_HEIGHT) + TOAST_PROGRESS_GAP;
