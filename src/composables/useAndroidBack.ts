import { onBeforeUnmount, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useStatusStore } from "@/stores/status";
import { setPlayerExpanded } from "@/services/playerTransition";
import { detectPlatform } from "@/platform/detect";
import { storePlugin } from "@/platform/android/plugins/store";

/** 原生返回键事件名，与 MainActivity.onBackPressed 的 triggerWindowJSEvent 对应 */
const BACK_EVENT = "splayerBack";

/** 处于打开状态的浮层选择器，命中后先关浮层而不是退出 */
const OPEN_OVERLAY_SELECTOR = [
  '[data-state="open"][role="dialog"]',
  '[data-state="open"][role="menu"]',
  '[data-state="open"][role="listbox"]',
  '[data-state="open"][data-dialog-content]',
].join(",");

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
 * 接管 Android 系统返回键：依次关闭浮层、收起全屏播放、回退路由，最后结束应用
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
    if (closeTopmostOverlay()) return;

    if (status.isPlayerExpanded) {
      setPlayerExpanded(false);
      return;
    }

    const canGoBack =
      window.history.state?.back !== null && window.history.state?.back !== undefined;
    if (canGoBack) {
      router.back();
      return;
    }

    void storePlugin.exitApp();
  };

  onMounted(() => window.addEventListener(BACK_EVENT, handleBack));
  onBeforeUnmount(() => window.removeEventListener(BACK_EVENT, handleBack));
};
