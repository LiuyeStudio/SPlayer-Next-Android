import { onBeforeUnmount, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useStatusStore } from "@/stores/status";
import { setPlayerExpanded } from "@/services/playerTransition";
import { detectPlatform } from "@/platform/detect";
import { storePlugin } from "@/platform/android/plugins/store";
import { toast, type ToastInstance } from "@/composables/useToast";
import i18n from "@/i18n";

/** 原生返回键事件名，与 MainActivity.onBackPressed 的 triggerWindowJSEvent 对应 */
const BACK_EVENT = "splayerBack";

/** 处于打开状态的浮层选择器，命中后先关浮层而不是退出 */
const OPEN_OVERLAY_SELECTOR = [
  '[data-state="open"][role="dialog"]',
  '[data-state="open"][role="menu"]',
  '[data-state="open"][role="listbox"]',
  '[data-state="open"][data-dialog-content]',
].join(",");

/** 双击退出的时间窗，毫秒，超时后重新计为第一次按下 */
const EXIT_CONFIRM_WINDOW_MS = 2000;

/** 首次按下时提示的停留时长，与时间窗一致，窗口失效时提示随之消失 */
const EXIT_HINT_DURATION_MS = 2000;

/** 上一次在根页面按下返回键的时间戳，0 表示当前没有待确认的退出 */
let lastExitPressAt = 0;

/** 退出提示的 toast 实例，复用以避免连续按下堆叠出一串提示 */
let exitHint: ToastInstance | null = null;

/**
 * 派发一次 Escape 按键，让 reka-ui 的浮层自行关闭
 * @returns 是否命中了打开的浮层
 */
const closeTopmostOverlay = (): boolean => {
  const overlay = document.querySelector(OPEN_OVERLAY_SELECTOR);
  if (!overlay) return false;
  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      bubbles: true,
      cancelable: true,
    }),
  );
  return true;
};

/**
 * 清空双击退出状态并收起提示，任何非退出行为发生后都视为重新计时
 * @returns 无返回值
 */
const resetExitConfirm = (): void => {
  lastExitPressAt = 0;
  exitHint?.close();
  exitHint = null;
};

/**
 * 在根页面按下返回键：首次只提示，时间窗内再按才结束应用
 * @returns 无返回值
 */
const requestExit = (): void => {
  const now = Date.now();
  if (now - lastExitPressAt <= EXIT_CONFIRM_WINDOW_MS) {
    resetExitConfirm();
    void storePlugin.exitApp();
    return;
  }

  lastExitPressAt = now;
  exitHint?.close();
  exitHint = toast.info(i18n.global.t("androidBack.exitHint"), {
    duration: EXIT_HINT_DURATION_MS,
  });
};

/**
 * 接管 Android 系统返回键：依次关闭浮层、收起全屏播放、回退路由，最后双击结束应用
 */
export const useAndroidBack = (): void => {
  if (detectPlatform() !== "android") return;

  const router = useRouter();
  const status = useStatusStore();

  /**
   * 返回键处理入口
   * @returns 无返回值，全部行为在内部完成
   */
  const handleBack = (): void => {
    if (closeTopmostOverlay()) {
      resetExitConfirm();
      return;
    }

    if (status.isPlayerExpanded) {
      setPlayerExpanded(false);
      resetExitConfirm();
      return;
    }

    const canGoBack =
      window.history.state?.back !== null && window.history.state?.back !== undefined;
    if (canGoBack) {
      router.back();
      resetExitConfirm();
      return;
    }

    requestExit();
  };

  onMounted(() => window.addEventListener(BACK_EVENT, handleBack));
  onBeforeUnmount(() => {
    window.removeEventListener(BACK_EVENT, handleBack);
    resetExitConfirm();
  });
};
