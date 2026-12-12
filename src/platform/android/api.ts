import {
  createAiModelApi,
  createCacheApi,
  createConfigApi,
  createHotkeyApi,
  createStatsApi,
  createSystemApi,
  createThemeApi,
  createUpdateApi,
} from "./adapters/core";
import {
  createAutomixApi,
  createMotionCoverApi,
  createNowPlayingApi,
  createPlayerApi,
} from "./adapters/playback";
import { createDownloadApi, createLibraryApi, createPlaylistApi } from "./adapters/library";
import { createApisApi, createLastfmApi, createStreamingApi } from "./adapters/streaming";
import { createRecognitionApi } from "./recognition/session";
import { createCommentsApi } from "./comments";
import { createLyricsApi, createOpenccApi } from "./adapters/lyrics";
import { createDesktopLyricApi } from "./adapters/desktop-lyric";
import {
  createDynamicIslandApi,
  createExternalApiGroup,
  createMcpGroup,
  createTaskbarLyricApi,
  createWindowApi,
} from "./adapters/unsupported";
import { createCloudApi } from "./cloud/api";
import { createPluginsApi } from "./plugin-host";
import type { AppApi } from "./types";

/**
 * 组装 Android 侧 window.api
 *
 * 形状与 electron/preload/index.d.ts 保持一致，未实现能力由 stub 兜底
 * @returns 可直接注入 window.api 的实现对象
 */
export const createAndroidApi = (): AppApi => {
  const library = createLibraryApi();

  return {
    config: createConfigApi(),
    player: createPlayerApi(),
    automix: createAutomixApi(),
    system: createSystemApi(),
    library,
    playlist: createPlaylistApi(),
    window: createWindowApi(),
    desktopLyric: createDesktopLyricApi(),
    dynamicIsland: createDynamicIslandApi(),
    taskbarLyric: createTaskbarLyricApi(),
    nowPlaying: createNowPlayingApi(),
    plugins: createPluginsApi({ library }),
    apis: createApisApi(),
    cloud: createCloudApi(),
    lyrics: createLyricsApi(),
    opencc: createOpenccApi(),
    comments: createCommentsApi(),
    download: createDownloadApi(),
    motionCover: createMotionCoverApi(),
    theme: createThemeApi(),
    cache: createCacheApi(),
    stats: createStatsApi(),
    hotkey: createHotkeyApi(),
    streaming: createStreamingApi(),
    recognition: createRecognitionApi(),
    lastfm: createLastfmApi(),
    externalApi: createExternalApiGroup(),
    mcp: createMcpGroup(),
    aiModel: createAiModelApi(),
    update: createUpdateApi(),
  };
};
