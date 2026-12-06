import type { DynamicIslandApi, TaskbarLyricApi, WindowApi } from "@shared/types/window";
import type { PluginsApi } from "@shared/types/plugin";
import type { CloudUploadApi } from "@shared/types/cloudUpload";
import type { ExternalApiStatus, McpStatus } from "@shared/types/settings";
import type { AppApi } from "../types";
import { renderBootFailure } from "../boot-failure";
import {
  closeDesktopLyric,
  isDesktopLyricOpen,
  onDesktopLyricVisibilityChange,
  toggleDesktopLyric,
} from "./desktop-lyric";
import { stubApi } from "./stub";

/** 监听关闭状态，用于外部 API 与 MCP 的初始查询 */
const offlineStatus = { listening: false, port: null, error: null };

/** 窗口分组：Android 无独立窗口，启动握手直接放行，桌面歌词改为原生浮窗 */
export const createWindowApi = (): WindowApi =>
  stubApi<WindowApi>("window", {
    ready: () => Promise.resolve(),
    startupComplete: () => Promise.resolve(),
    startupFailed: (message: string) => renderBootFailure(message),
    setPlayerExpanded: () => undefined,
    minimize: () => undefined,
    toggleMaximize: () => undefined,
    toggleFullscreen: () => undefined,
    hide: () => undefined,
    quit: () => undefined,
    isMaximized: () => Promise.resolve(false),
    isFullscreen: () => Promise.resolve(false),
    toggleDesktopLyric,
    closeDesktopLyric,
    isDesktopLyricOpen,
    onDesktopLyricVisibilityChange,
    isDynamicIslandOpen: () => Promise.resolve(false),
    isTaskbarLyricOpen: () => Promise.resolve(false),
  });

/** 任务栏歌词分组，Android 不提供任务栏歌词 */
export const createTaskbarLyricApi = (): TaskbarLyricApi =>
  stubApi<TaskbarLyricApi>("taskbarLyric");

/** 灵动岛分组，Android 不提供灵动岛 */
export const createDynamicIslandApi = (): DynamicIslandApi =>
  stubApi<DynamicIslandApi>("dynamicIsland");

/** 插件分组，Android 阶段二接入 QuickJS */
export const createPluginsApi = (): PluginsApi => stubApi<PluginsApi>("plugins");

/** 云上传分组 */
export const createCloudApi = (): CloudUploadApi => stubApi<CloudUploadApi>("cloud");

/** 外部 API 分组：Android 不监听局域网端口 */
export const createExternalApiGroup = (): AppApi["externalApi"] =>
  stubApi<AppApi["externalApi"]>("externalApi", {
    getStatus: () =>
      Promise.resolve({ ...offlineStatus, allowLan: false, host: null } as ExternalApiStatus),
    restart: () =>
      Promise.resolve({ ...offlineStatus, allowLan: false, host: null } as ExternalApiStatus),
  });

/** MCP 分组：Android 不监听 */
export const createMcpGroup = (): AppApi["mcp"] =>
  stubApi<AppApi["mcp"]>("mcp", {
    getStatus: () => Promise.resolve({ ...offlineStatus } as McpStatus),
    restart: () => Promise.resolve({ ...offlineStatus } as McpStatus),
  });
