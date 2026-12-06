import { registerNativePlugin, subscribeNativeEvent } from "../native";

/** 原生浮窗歌词行，时间单位毫秒 */
export interface NativeOverlayLine {
  /** 起始时间 */
  start: number;
  /** 结束时间，未知为 0 */
  end: number;
  /** 歌词原文 */
  text: string;
  /** 翻译文本，无翻译为空串 */
  translation: string;
}

/** 原生浮窗样式，字段与 `settings.system.desktopLyric` 对应 */
export interface NativeOverlayStyle {
  /** 字号，单位 sp */
  fontSize: number;
  /** 字重，600 及以上加粗 */
  fontWeight: number;
  /** 已播放颜色 */
  playedColor: string;
  /** 未播放颜色 */
  unplayedColor: string;
  /** 描边颜色 */
  strokeColor: string;
  /** 是否绘制背景遮罩 */
  backgroundMask: boolean;
  /** 遮罩颜色 */
  backgroundMaskColor: string;
  /** 是否显示下一行 */
  doubleLine: boolean;
  /** 是否显示翻译 */
  showTranslation: boolean;
  /** 对齐方式 left / center / right */
  align: string;
  /** 整体不透明度 0-1 */
  opacity: number;
  /** 是否逐字高亮 */
  wordByWord: boolean;
  /** 是否锁定，锁定后点击穿透 */
  locked: boolean;
  /** 控制条锁定按钮文案 */
  labelLock: string;
  /** 控制条解锁按钮文案 */
  labelUnlock: string;
  /** 控制条关闭按钮文案 */
  labelClose: string;
}

/** 浮窗显示结果 */
export interface OverlayShowResult {
  /** 是否已显示 */
  ok: boolean;
  /** 失败原因，overlay-permission 表示缺少悬浮窗权限 */
  error?: "overlay-permission" | "window-rejected";
}

/** 原生浮窗插件接口 */
export interface SplayerLyricOverlayPlugin {
  /** 查询悬浮窗权限 */
  hasPermission: () => Promise<{ granted: boolean }>;
  /** 跳转系统悬浮窗权限设置页，返回当前状态 */
  requestPermission: () => Promise<{ granted: boolean }>;
  /** 显示浮窗 */
  show: () => Promise<OverlayShowResult>;
  /** 移除浮窗 */
  hide: () => Promise<void>;
  /** 查询浮窗是否显示中 */
  isShowing: () => Promise<{ showing: boolean }>;
  /** 下发整首歌词 */
  setLines: (options: {
    lines: NativeOverlayLine[];
    title: string;
    artist: string;
  }) => Promise<void>;
  /** 下发样式快照 */
  setStyle: (options: NativeOverlayStyle) => Promise<void>;
  /** 锚定播放进度 */
  setPlayback: (options: { position: number; playing: boolean; speed: number }) => Promise<void>;
}

/** 原生浮窗插件代理 */
export const lyricOverlayPlugin =
  registerNativePlugin<SplayerLyricOverlayPlugin>("SplayerLyricOverlay");

/**
 * 订阅原生浮窗事件
 * @param eventName - 事件名，取值 permissionChanged / lockChanged / closed
 * @param handler - 事件处理
 * @returns 退订函数
 */
export const onLyricOverlayEvent = <T>(
  eventName: string,
  handler: (payload: T) => void,
): (() => void) =>
  subscribeNativeEvent<T>(
    lyricOverlayPlugin as unknown as { addListener: never },
    eventName,
    handler,
  );
