import type { Platform } from "@shared/types/platform";
import { detectPlatform, type AppPlatform } from "./detect";

/** 平台能力标识，界面据此裁剪入口而不是依赖运行时报错 */
export type Capability =
  | "localLibrary"
  | "playlist"
  | "streaming"
  | "onlinePlatform"
  | "download"
  | "lyrics"
  | "equalizer"
  | "fft"
  | "backgroundPlayback"
  | "deviceSwitch"
  | "desktopLyric"
  | "taskbarLyric"
  | "dynamicIsland"
  | "windowControls"
  | "hotkey"
  | "plugins"
  | "mcp"
  | "externalApi"
  | "autoUpdate"
  | "automix"
  | "audioCapture"
  | "tagEditor"
  | "cloudUpload"
  | "aiModel"
  | "motionCover"
  | "opencc"
  | "fileAssociation";

/** 桌面可用的全部能力 */
const DESKTOP_CAPABILITIES: Record<Capability, boolean> = {
  localLibrary: true,
  playlist: true,
  streaming: true,
  onlinePlatform: true,
  download: true,
  lyrics: true,
  equalizer: true,
  fft: true,
  backgroundPlayback: true,
  deviceSwitch: true,
  desktopLyric: true,
  taskbarLyric: true,
  dynamicIsland: true,
  windowControls: true,
  hotkey: true,
  plugins: true,
  mcp: true,
  externalApi: true,
  autoUpdate: true,
  automix: true,
  audioCapture: true,
  tagEditor: true,
  cloudUpload: true,
  aiModel: true,
  motionCover: true,
  opencc: true,
  fileAssociation: true,
};

/** Android 已实现的能力，其余入口在界面上隐藏 */
const ANDROID_CAPABILITIES: Record<Capability, boolean> = {
  localLibrary: true,
  playlist: true,
  streaming: true,
  onlinePlatform: true,
  download: true,
  lyrics: true,
  equalizer: true,
  fft: true,
  backgroundPlayback: true,
  deviceSwitch: true,
  desktopLyric: true,
  taskbarLyric: false,
  dynamicIsland: false,
  windowControls: false,
  hotkey: false,
  plugins: true,
  mcp: false,
  externalApi: false,
  autoUpdate: false,
  automix: false,
  audioCapture: false,
  tagEditor: false,
  cloudUpload: false,
  aiModel: false,
  motionCover: false,
  opencc: false,
  fileAssociation: true,
};

/** 当前平台 */
export const platform: AppPlatform = detectPlatform();

/** 当前平台的能力表 */
export const capabilities: Record<Capability, boolean> =
  platform === "android" ? ANDROID_CAPABILITIES : DESKTOP_CAPABILITIES;

/**
 * 判断当前平台是否具备某项能力
 * @param capability - 能力标识
 * @returns 是否可用
 */
export const can = (capability: Capability): boolean => capabilities[capability];

/**
 * 本机可以直接搜索的在线平台
 *
 * 只列出官方接口真正可用的平台：Android 没有 QQ 音乐与酷狗的等价实现，
 * 这两个平台的内容只能通过音源插件自己的搜索动作获得，不应额外生成内置平台 tab
 */
export const searchablePlatforms: readonly Platform[] =
  platform === "android" ? ["netease"] : ["netease", "qqmusic", "kugou"];
