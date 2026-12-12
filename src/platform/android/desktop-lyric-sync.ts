import type { DesktopLyricSettings } from "@shared/types/settings";
import type { LyricLine } from "lyric-kit";
import i18n from "@/i18n";
import { getCurrentTime, isPlaying } from "@/services/playback";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { useStatusStore } from "@/stores/status";
import { INTERLUDE_TEXT, isInterludeLine } from "@/utils/lyric/interlude";
import {
  getDesktopLyricOpen,
  isDesktopLyricOpen,
  onDesktopLyricVisibilityChange,
} from "./adapters/desktop-lyric";
import {
  lyricOverlayPlugin,
  type NativeOverlayLine,
  type NativeOverlayStyle,
} from "./plugins/lyricOverlay";

/** 播放进度重锚间隔，5Hz；行内高亮由原生按帧自行插值，重锚只负责纠偏 */
const PLAYBACK_PUSH_MS = 200;

/** 样式合并窗口；拖滑条会连发几十次变化，只把稳定后的值过桥一次 */
const STYLE_PUSH_MS = 120;

/** 同步器是否已安装，避免 HMR 重复挂定时器 */
let installed = false;

/**
 * 把渲染层歌词转成原生行
 * @param lines - 已解析歌词，含翻译
 * @returns 原生浮窗使用的行数组
 */
const toNativeLines = (lines: LyricLine[]): NativeOverlayLine[] =>
  lines
    .filter((line) => !line.isBG)
    .map((line) => {
      const text = line.words.map((word) => word.word).join("");

      return {
        start: line.startTime,
        end: line.endTime,
        // 间奏行没有任何文字，原生浮窗拿到空文本会显示空条，用三个点占位
        text: text || (isInterludeLine(line) ? INTERLUDE_TEXT : ""),
        translation: line.translatedLyric,
      };
    });

/**
 * 把设置快照转成原生样式
 * @param config - 桌面歌词设置
 * @returns 原生浮窗使用的样式
 */
const toNativeStyle = (config: DesktopLyricSettings): NativeOverlayStyle => ({
  fontSize: config.fontSize,
  fontWeight: config.fontWeight,
  playedColor: config.playedColor,
  unplayedColor: config.unplayedColor,
  strokeColor: config.strokeColor,
  backgroundMask: config.backgroundMask,
  backgroundMaskColor: config.backgroundMaskColor,
  doubleLine: config.doubleLine,
  showTranslation: config.showTranslation,
  align: config.align,
  opacity: config.opacity ?? 1,
  maxWidth: config.maxWidth ?? 0,
  maxHeight: config.maxHeight ?? 0,
  wordByWord: config.wordByWord,
  animation: config.animation,
  locked: config.locked,
  labelLock: i18n.global.t("settings.desktopLyricOverlay.lock"),
  labelUnlock: i18n.global.t("settings.desktopLyricOverlay.unlock"),
  labelClose: i18n.global.t("settings.desktopLyricOverlay.close"),
  vertical: config.orientation === "vertical",
  labelOrientation: i18n.global.t("settings.desktopLyricOverlay.orientation"),
  labelLocked: i18n.global.t("settings.desktopLyricOverlay.locked"),
});

/**
 * 安装桌面歌词浮窗同步器
 *
 * 渲染层只负责歌词文本、样式与播放锚点，行内进度与滚动由原生窗口自行推进，
 * 这样 WebView 退到后台被限流时浮窗仍能继续走词
 */
export const installDesktopLyricSync = async (): Promise<void> => {
  if (installed) return;
  installed = true;

  const settingsStore = useSettingsStore();
  const mediaStore = useMediaStore();
  const statusStore = useStatusStore();
  let timer: number | undefined;
  /** 样式合并定时器 */
  let styleTimer: number | undefined;
  /** 浮窗是否打开，关闭时 watcher 不再过桥 */
  let active = false;
  /** 上一次推送的歌词签名，同一份歌词（含空歌词）不重复过桥 */
  let linesSignature = "";

  /** 推送整首歌词与歌曲信息 */
  const pushLines = (): void => {
    if (!active) return;
    const lines = toNativeLines(mediaStore.parsedLyric);
    const title = mediaStore.track?.title ?? "";
    const artist = mediaStore.track?.artists.map((item) => item.name).join(" / ") ?? "";
    const signature = `${title}|${artist}|${lines.length}|${lines[0]?.start ?? -1}|${
      lines[lines.length - 1]?.end ?? -1
    }|${lines.reduce((total, line) => total + line.text.length, 0)}`;
    if (signature === linesSignature) return;
    linesSignature = signature;
    void lyricOverlayPlugin.setLines({ lines, title, artist });
  };

  /** 推送样式快照 */
  const pushStyle = (): void => {
    if (!active) return;
    void lyricOverlayPlugin.setStyle(toNativeStyle(settingsStore.system.desktopLyric));
  };

  /** 合并连续变更：滑条拖动中不过桥，松手后只下发一次，避免浮窗跟着每一档重排 */
  const scheduleStyle = (): void => {
    if (styleTimer !== undefined) window.clearTimeout(styleTimer);
    styleTimer = window.setTimeout(() => {
      styleTimer = undefined;
      pushStyle();
    }, STYLE_PUSH_MS);
  };

  /** 重锚播放进度，原生据此插值 */
  const pushPlayback = (): void => {
    if (!active) return;
    void lyricOverlayPlugin.setPlayback({
      position: getCurrentTime(),
      playing: isPlaying(),
      speed: statusStore.speed,
    });
  };

  /** 浮窗打开时开始推送 */
  const start = (): void => {
    active = true;
    linesSignature = "";
    if (styleTimer !== undefined) {
      window.clearTimeout(styleTimer);
      styleTimer = undefined;
    }
    pushLines();
    pushStyle();
    pushPlayback();
    if (timer === undefined) timer = window.setInterval(pushPlayback, PLAYBACK_PUSH_MS);
  };

  /** 浮窗关闭时停止推送，避免无谓的桥调用 */
  const stop = (): void => {
    active = false;
    linesSignature = "";
    if (styleTimer !== undefined) {
      window.clearTimeout(styleTimer);
      styleTimer = undefined;
    }
    if (timer === undefined) return;
    window.clearInterval(timer);
    timer = undefined;
  };

  watch(() => mediaStore.parsedLyric, pushLines);
  watch(() => mediaStore.track, pushLines);
  watch(() => settingsStore.system.desktopLyric, scheduleStyle, { deep: true });
  watch(() => settingsStore.locale, scheduleStyle);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && getDesktopLyricOpen()) pushPlayback();
  });
  onDesktopLyricVisibilityChange((open) => (open ? start() : stop()));

  if (await isDesktopLyricOpen()) start();
};
