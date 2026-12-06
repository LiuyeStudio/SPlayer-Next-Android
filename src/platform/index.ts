import { platform } from "./capabilities";
import { createAndroidApi } from "./android/api";
import { applyNativeSafeArea, watchSafeArea } from "./android/safe-area";
import { applyStoredUiZoom } from "./android/app-zoom";

/**
 * 安装平台桥接
 *
 * Android 下 preload 不存在，需在首个业务模块加载前注入同形状的 window.api；
 * 桌面端保留 preload 注入的原对象，不做任何覆盖
 * @returns 安全区与界面缩放写入完成后的 promise，启动流程需等待，避免首帧顶到状态栏或缩放跳变
 */
export const installPlatformBridge = async (): Promise<void> => {
  if (platform !== "android") return;
  if (!window.api) {
    window.api = createAndroidApi();
    window.electron = {
      process: {
        versions: {
          electron: "capacitor",
          chrome: navigator.userAgent,
          node: "0",
        },
      },
    } as unknown as Window["electron"];
  }
  await applyNativeSafeArea();
  await applyStoredUiZoom();
  watchSafeArea();
};
