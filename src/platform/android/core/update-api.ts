import type { UpdateApi, UpdateEvent, UpdateState } from "@shared/types/update";
import { getLatestReleaseDetail } from "@/apis/github";
import { openExternal } from "@/utils/url";
import { compareVersion } from "@/utils/version";
import { getConfigValue } from "./settings-store";

/** 渲染层订阅者，Android 侧没有主进程事件源，由这里主动推送 */
const listeners = new Set<(event: UpdateEvent) => void>();

/**
 * 读取当前更新通道
 * @returns 配置中的通道，非法值回落到 stable
 */
const readChannel = (): UpdateState["channel"] => {
  const value = getConfigValue("update.channel");
  if (value === "beta" || value === "nightly") return value;
  return "stable";
};

/** 当前快照，Android 侧只在内存中维护 */
let state: UpdateState = {
  revision: 0,
  channel: "stable",
  phase: "idle",
  mode: "external",
  meta: null,
  percent: 0,
  error: null,
};

/**
 * 生成下一版快照
 * @param patch - 需要覆盖的字段
 * @returns 新快照
 */
const next = (patch: Partial<UpdateState>): UpdateState => {
  state = { ...state, ...patch, revision: state.revision + 1, channel: readChannel() };
  return state;
};

/**
 * 把快照推给渲染层，弹窗与提示由 store 统一决定
 * @param notification - 需要提示的结果类型
 * @param manual - 是否由用户手动触发
 */
const emit = (notification?: UpdateEvent["notification"], manual = false): void => {
  const event: UpdateEvent = { state, notification, manual };
  for (const listener of listeners) listener(event);
};

/**
 * 创建更新分组实现
 *
 * Android 没有应用内安装流程，检查更新直接比对 GitHub Releases，
 * 有新版时交给更新弹窗展示说明并跳转发布页下载
 * @returns 更新 API
 */
export const createUpdateApi = (): UpdateApi => ({
  getState: async () => ({ ...state, channel: readChannel() }),
  check: async (manual: boolean) => {
    next({ phase: "checking", percent: 0, error: null });
    emit(undefined, manual);
    const release = await getLatestReleaseDetail(__APP_REPO_URL__);
    if (!release) {
      next({
        phase: "error",
        mode: "external",
        meta: null,
        error: { source: "check", message: "GitHub 请求失败" },
      });
      emit("error", manual);
      return state;
    }
    if (compareVersion(release.version, __APP_VERSION__) <= 0) {
      next({ phase: "upToDate", mode: "external", meta: null, error: null });
      emit("upToDate", manual);
      return state;
    }
    next({
      phase: "available",
      mode: "external",
      error: null,
      meta: {
        version: release.version,
        releaseNotes: release.notes,
        releaseDate: release.publishedAt,
        size: 0,
        releaseUrl: release.url,
      },
    });
    emit("available", manual);
    return state;
  },
  download: async () =>
    next({ phase: "error", error: { source: "download", message: "Android 版本请从发布页下载" } }),
  install: async () =>
    next({ phase: "error", error: { source: "install", message: "Android 版本请从发布页下载" } }),
  openDownloadPage: async () =>
    openExternal(state.meta?.releaseUrl ?? `${__APP_REPO_URL__}/releases`),
  onEvent: (callback) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  },
});
