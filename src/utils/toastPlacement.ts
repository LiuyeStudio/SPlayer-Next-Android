/** 提示与底部播放条之间的间距 */
const TOAST_GAP = 12;

/** 全屏播放页提示与进度条上沿的间距，比列表页略紧，让提示贴近进度条又不压住它 */
const TOAST_PROGRESS_GAP = 10;

/** 提示需要让开的底部锚点，单位像素 */
export interface ToastAnchors {
  /** 列表页底部最高遮挡物（播放条 / 底部导航）上沿到视口底部的距离，没有遮挡物时为 0 */
  bar: number;
  /** 全屏播放页进度条上沿到视口底部的距离，尚未测量到进度条时为 null */
  progress: number | null;
}

/**
 * 计算提示容器距视口底部的偏移
 *
 * 列表页要让开播放条，全屏播放页要让开进度条与控制区，两处锚点都由布局侧测量，
 * 这里只按当前场景取一个值，保证全 App 的提示位置只有这一处来源
 * @param anchors - 当前场景可用的底部锚点
 * @returns 提示容器距视口底部的像素值
 */
export const resolveToastBottom = (anchors: ToastAnchors): number => {
  if (anchors.progress !== null) return anchors.progress + TOAST_PROGRESS_GAP;
  return Math.max(anchors.bar, 0) + TOAST_GAP;
};
