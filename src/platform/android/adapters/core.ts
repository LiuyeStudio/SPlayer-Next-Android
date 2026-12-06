import type { AiModelApi } from "@shared/types/ai";
import type { HotkeyApi } from "@shared/types/hotkey";
import type { ConfigApi } from "@shared/types/settings";
import type { StatsApi } from "@shared/types/stats";
import type { UpdateApi } from "@shared/types/update";
import { createAiModelApi as buildAiModelApi } from "../core/ai-model-api";
import { createCacheApi as buildCacheApi } from "../core/cache-api";
import { createConfigApi as buildConfigApi } from "../core/config-api";
import { createHotkeyApi as buildHotkeyApi } from "../core/hotkey-api";
import { createStatsApi as buildStatsApi } from "../core/stats-api";
import { createSystemApi as buildSystemApi } from "../core/system-api";
import { createThemeApi as buildThemeApi } from "../core/theme-api";
import { createUpdateApi as buildUpdateApi } from "../core/update-api";
import type { CacheApi, SystemApi, ThemeApi } from "../types";

/** 配置分组，WebView 内以 JSON 存 localStorage，并异步镜像到原生偏好，
 * 使原生侧后续可读到同一份配置 */
export const createConfigApi = (): ConfigApi => buildConfigApi();

/** 系统分组，Android 下负责标识、字体、文件选择等系统交互 */
export const createSystemApi = (): SystemApi => buildSystemApi();

/** 主题分组，背景图选择走 WebView 文件选择器并压缩为可持久化的 data URL */
export const createThemeApi = (): ThemeApi => buildThemeApi();

/** 缓存分组，包含缓存统计、清理与歌曲文件租约 */
export const createCacheApi = (): CacheApi => buildCacheApi();

/** 统计分组，播放记录落盘到应用数据目录的 stats.json */
export const createStatsApi = (): StatsApi => buildStatsApi();

/** 快捷键分组，Android 无全局快捷键，只读写绑定配置 */
export const createHotkeyApi = (): HotkeyApi => buildHotkeyApi();

/** 更新分组，Android 由应用分发渠道负责 */
export const createUpdateApi = (): UpdateApi => buildUpdateApi();

/** AI 模型分组，配置存 localStorage，密钥明文保存在本机 */
export const createAiModelApi = (): AiModelApi => buildAiModelApi();
