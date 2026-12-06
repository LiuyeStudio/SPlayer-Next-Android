import type { UpdateApi, UpdateState } from "@shared/types/update";
import { getConfigValue } from "./settings-store";

/** 空退订函数 */
const noop = (): void => {};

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
  mode: "store",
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

/** 分发渠道更新说明，同时用作错误信息 */
const STORE_NOTICE = "Android 版本由应用商店负责更新";

/**
 * 创建更新分组实现
 *
 * Android 通过应用商店分发，没有应用内下载与安装流程，
 * 检查更新一律返回「已是最新」，下载与安装直接给出失败快照
 * @returns 更新 API
 */
export const createUpdateApi = (): UpdateApi => ({
  getState: async () => ({ ...state, channel: readChannel() }),
  check: async (_manual: boolean) => next({ phase: "upToDate", percent: 0, error: null }),
  download: async () =>
    next({ phase: "error", error: { source: "download", message: STORE_NOTICE } }),
  install: async () =>
    next({ phase: "error", error: { source: "install", message: STORE_NOTICE } }),
  openDownloadPage: async () => {},
  onEvent: () => noop,
});
