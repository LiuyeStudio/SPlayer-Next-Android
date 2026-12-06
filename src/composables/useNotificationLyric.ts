import { onScopeDispose, watch } from "vue";
import { findLyricIndex, type LyricLine } from "lyric-kit";
import { detectPlatform } from "@/platform/detect";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { useStatusStore } from "@/stores/status";
import { INTERLUDE_TEXT, isInterludeLine } from "@/utils/lyric/interlude";

/** 推送最小间隔，与原生侧 500ms 的通知重绘节奏保持一致 */
const PUSH_INTERVAL_MS = 500;

/** 通知栏歌词文本上限，与原生侧的截断长度一致 */
const MAX_LINE_CHARS = 40;

/** 无歌词时下发的空载荷 */
const EMPTY_LYRIC = { line: "", next: "" };

/**
 * 取一行歌词的纯文本
 * @param line - 歌词行，可为空
 * @returns 该行文本，逐字歌词按字拼接，回退到翻译，间奏行给三个点
 */
const lineText = (line: LyricLine | undefined): string => {
  if (!line) return "";
  const words = line.words
    .map((word) => word.word)
    .join("")
    .trim();
  // 间奏行没有任何文字，通知栏空一行看起来像歌词丢了，用三个点占位
  const text =
    words || line.translatedLyric.trim() || (isInterludeLine(line) ? INTERLUDE_TEXT : "");
  return text.length > MAX_LINE_CHARS ? text.slice(0, MAX_LINE_CHARS) : text;
};

/**
 * 把当前歌词行同步到 Android 通知栏
 *
 * 时间取播放状态里的位置推送（原生 5Hz），不用 RAF：退到后台后 RAF 会停，
 * 但通知栏正是后台场景；只有文本变化才下发，并按 500ms 合并，避免通知反复重绘
 */
export const useNotificationLyric = (): void => {
  if (detectPlatform() !== "android") return;

  const media = useMediaStore();
  const status = useStatusStore();
  const settings = useSettingsStore();

  let lastKey = `${EMPTY_LYRIC.line}\u0000${EMPTY_LYRIC.next}\u0000false`;
  let lastPushedAt = 0;
  let pushedOnce = false;
  let lastTrackId: string | null = null;
  let pending: { line: string; next: string; asTitle: boolean } | null = null;
  let trailingTimer: ReturnType<typeof setTimeout> | null = null;

  /** 下发当前挂起的载荷 */
  const flush = (): void => {
    trailingTimer = null;
    const payload = pending;
    pending = null;
    if (!payload) return;
    lastPushedAt = Date.now();
    lastKey = `${payload.line}\u0000${payload.next}\u0000${payload.asTitle}`;
    const push = window.api.player.setNotificationLyric;
    if (!push) return;
    pushedOnce = true;
    void push(payload).catch((error: unknown) => {
      console.warn("[android:notifLyric] 推送歌词失败", error);
    });
  };

  /**
   * 计算当前应展示的两行歌词
   * @returns 当前行与下一行，无可展示内容时都为空串
   */
  const resolveLyric = (): { line: string; next: string } => {
    if (!media.track) return EMPTY_LYRIC;
    if (status.state === "idle" || status.state === "stopped") return EMPTY_LYRIC;
    const lines = media.parsedLyric;
    if (!lines.length) return EMPTY_LYRIC;
    const index = findLyricIndex(lines, status.position + status.lyricOffsetMs);
    if (index < 0) return { line: "", next: lineText(lines[0]) };
    return { line: lineText(lines[index]), next: lineText(lines[index + 1]) };
  };

  /**
   * 按节流把歌词推给原生
   * @param force - 切歌或换歌词时立即推送，不等节流窗口
   */
  const sync = (force = false): void => {
    const resolved = resolveLyric();
    const payload = { ...resolved, asTitle: settings.system.system.notificationLyricAsTitle };
    const key = `${payload.line}\u0000${payload.next}\u0000${payload.asTitle}`;
    if (key === lastKey) return;
    // 还没有推送过时，空歌词不必下发，否则会为了改一行文字把播放服务拉起来
    if (!pushedOnce && !payload.line && !payload.next) {
      lastKey = key;
      return;
    }
    pending = payload;
    const wait = force ? 0 : PUSH_INTERVAL_MS - (Date.now() - lastPushedAt);
    if (wait <= 0) {
      if (trailingTimer !== null) {
        clearTimeout(trailingTimer);
        trailingTimer = null;
      }
      flush();
      return;
    }
    if (trailingTimer === null) trailingTimer = setTimeout(flush, wait);
  };

  watch(
    [
      () => media.parsedLyric,
      () => status.position,
      () => status.state,
      () => status.lyricOffsetMs,
      () => settings.system.system.notificationLyricAsTitle,
    ],
    () => {
      const trackId = media.track?.id ?? null;
      const switched = trackId !== lastTrackId;
      lastTrackId = trackId;
      sync(switched);
    },
    { immediate: true },
  );

  onScopeDispose(() => {
    if (trailingTimer !== null) clearTimeout(trailingTimer);
    trailingTimer = null;
  });
};
