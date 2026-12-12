import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";

/**
 * 原生曲终接管时本地曲目的在线歌词补取
 *
 * 这一组用真实的歌词加载模块跑完整链路，只把 window.api 的在线接口换成 mock，
 * 覆盖「后台原生前进到没有内嵌歌词的本地曲目」这条真机才触发得到的路径
 */

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
  seek: vi.fn(),
  stop: vi.fn(),
  matchByQuery: vi.fn(),
  matchById: vi.fn(),
  readTrackDetail: vi.fn(),
  setNotificationLyric: vi.fn(),
  nowPlayingUpdate: vi.fn(),
}));

/** 歌词来源偏好，按用例切换 */
const settingsState = vi.hoisted(() => ({ lyricSourcePreference: "auto" }));

vi.mock("@/apis/netease", () => ({ netease: {}, neteaseCall: vi.fn() }));
vi.mock("@/apis/song/qqmusic", () => ({ resolveQQMusicUrl: vi.fn() }));
vi.mock("@/apis/song/kugou", () => ({ resolveKugouUrl: vi.fn() }));
vi.mock("@/stores/user", () => ({
  useUserStore: () => ({ isLoggedIn: true, fetchStatus: async () => true }),
}));
vi.mock("@/stores/settings", () => ({
  useSettingsStore: () => ({
    preset: { skipKeywordsSongs: false, skipTrackKeywords: [] },
    player: { songLevel: "hq", allowTrialPlay: false },
    system: {
      cache: { songCache: { enabled: false } },
      player: { rememberLastTrack: true },
      lyric: { enableOnlineTTMLLyric: false },
      localLyric: { enableLocalLyricOverride: false, repoDirs: [] },
    },
    lyric: {
      cjkTransform: "none",
      lyricSourcePreference: settingsState.lyricSourcePreference,
      lyricSourceOrder: ["netease", "qqmusic", "kugou"],
      lyricFormatOrder: ["ttml", "qrc", "krc", "lrc"],
      smartPreferOnline: true,
      preferPluginLyric: false,
      enableOnlineTTMLLyric: false,
    },
  }),
}));
vi.mock("@/stores/plugins", () => ({ usePluginsStore: () => ({ list: [] }) }));
vi.mock("@/stores/streaming", () => ({ useStreamingStore: () => ({ activeServerId: null }) }));
vi.mock("@/stores/history", () => ({ useHistoryStore: () => ({ record: vi.fn() }) }));
vi.mock("@/stores/library", () => ({ useLibraryStore: vi.fn() }));
vi.mock("localforage", () => ({
  default: { createInstance: () => ({ setItem: async () => null }) },
}));
vi.mock("./fm", () => ({}));
vi.mock("./stats", () => ({ installPlayStats: vi.fn(), onTrackEnded: vi.fn() }));
vi.mock("@/services/nextTrackPreloader", () => ({
  consumePreloadedTrack: () => null,
  invalidateNextTrackPreload: vi.fn(),
  scheduleNextTrackPreload: vi.fn(),
  peekPreparedTrack: () => null,
  beginPreparedTransition: () => null,
  finishPreparedTransition: vi.fn(),
}));
vi.mock("@/services/coverLoader", () => ({ loadCoverForTrack: vi.fn() }));
vi.mock("@/services/abLoop", () => ({ reset: vi.fn(), checkLoop: vi.fn() }));
vi.mock("@/services/cacheScheduler", () => ({
  cancel: vi.fn(),
  schedule: vi.fn(),
  tick: vi.fn(),
}));
vi.mock("@/services/deviceVolume", () => ({ getDeviceVolume: vi.fn(), setDeviceVolume: vi.fn() }));
vi.mock("@/composables/useFavorite", () => ({ useFavorite: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/composables/useDialog", () => ({ dialog: { alert: async () => undefined } }));
vi.mock("@/utils/color", () => ({ extractColorFromUrl: vi.fn() }));
vi.mock("@/i18n", () => ({
  default: { global: { t: (key: string) => key, te: () => true } },
}));

const tracks: Track[] = [
  {
    id: "local-a",
    title: "本地上一首",
    source: "local",
    path: "D:/music/a.flac",
    artists: [{ name: "本地歌手" }],
    duration: 180000,
  },
  {
    id: "local-b",
    title: "本地下一首",
    source: "local",
    path: "D:/music/b.flac",
    artists: [{ name: "本地歌手" }],
    duration: 240000,
  },
];

/** 本地曲目的音频详情，本组用例只关心歌词字段 */
const localQuality = {
  sampleRate: 44100,
  channels: 2,
  bitsPerSample: 16,
  bitRate: 900,
  codec: "flac",
};

/** 没有内嵌歌词、也没有同名歌词文件的曲目详情 */
const detailWithoutLyric = { embeddedLyric: null, externalLyrics: [], quality: localQuality };

/** 只有内嵌歌词的曲目详情 */
const detailWithEmbedded = {
  embeddedLyric: "[00:00.50]内嵌歌词\n[00:03.00]第二行",
  externalLyrics: [],
  quality: localQuality,
};

let player: typeof import("./index");
let status: ReturnType<typeof import("@/stores/status").useStatusStore>;
let media: ReturnType<typeof import("@/stores/media").useMediaStore>;

describe("原生曲终接管：本地曲目的在线歌词补取", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    settingsState.lyricSourcePreference = "auto";
    const { createPinia, setActivePinia } = await import("pinia");
    setActivePinia(createPinia());
    mocks.readTrackDetail.mockResolvedValue(detailWithoutLyric);
    mocks.matchByQuery.mockResolvedValue({
      ok: true,
      data: { platform: "netease", format: "lrc", content: "[00:01.00]在线歌词" },
    });
    Object.assign(window, {
      api: {
        player: {
          load: mocks.load,
          play: mocks.play,
          pause: mocks.pause,
          seek: mocks.seek,
          stop: mocks.stop,
          readTrackDetail: mocks.readTrackDetail,
          setNotificationLyric: mocks.setNotificationLyric,
        },
        lyrics: {
          matchByQuery: mocks.matchByQuery,
          matchById: mocks.matchById,
          matchLocalLyric: async () => ({ ok: true, data: null }),
          getManualMatch: async () => null,
          searchCandidates: async () => ({ ok: true, data: [] }),
          fetchTTMLOverlay: async () => ({ ok: true, data: null }),
          fetchTTMLById: async () => ({ ok: true, data: null }),
          searchTTML: async () => ({ ok: true, data: null }),
        },
        plugins: { matchLyric: async () => null },
        download: { lookup: async () => null },
        nowPlaying: { update: mocks.nowPlayingUpdate },
      },
    });
    const queue = await import("@/stores/queue");
    queue.setQueue(tracks);
    status = (await import("@/stores/status")).useStatusStore();
    media = (await import("@/stores/media")).useMediaStore();
    media.setTrack(tracks[0]!);
    status.playIndex = 0;
    status.state = "playing";
    status.position = 179500;
    status.duration = 180000;
    const playback = await import("@/services/playback");
    playback.setDuration(180000);
    playback.setCurrentTime(179500, { force: true });
    playback.setPlaying(true);
    player = await import("./index");
  });

  it("本地曲目没有内嵌歌词时，接管后会联网补歌词", async () => {
    await player.adoptNativeAdvance("local-b");

    expect(media.track?.id).toBe("local-b");
    // 轻量路径就已发起在线匹配，不必等详情（补歌词是后台异步的，这里等到它落地）
    await vi.waitFor(() => expect(mocks.matchByQuery).toHaveBeenCalled());
    await vi.waitFor(() => expect(media.parsedLyric.length).toBeGreaterThan(0));
    expect(media.activeLyric?.source).toBe("online");
    expect(media.parsedLyric).toHaveLength(1);
  });

  it("关闭在线歌词时保持暂无歌词，不再联网", async () => {
    settingsState.lyricSourcePreference = "self";

    await player.adoptNativeAdvance("local-b");
    await vi.waitFor(() => expect(mocks.readTrackDetail).toHaveBeenCalled());

    expect(mocks.matchByQuery).not.toHaveBeenCalled();
    expect(mocks.matchById).not.toHaveBeenCalled();
    expect(media.parsedLyric).toHaveLength(0);
  });

  it("在线没命中时，补读详情能把内嵌歌词填上", async () => {
    mocks.matchByQuery.mockResolvedValue({ ok: true, data: null });
    mocks.readTrackDetail.mockResolvedValue(detailWithEmbedded);

    await player.adoptNativeAdvance("local-b");

    await vi.waitFor(() => expect(media.parsedLyric).toHaveLength(2));
    expect(media.activeLyric?.source).toBe("embedded");
    expect(media.parsedLyric[0]?.words.map((word) => word.word).join("")).toBe("内嵌歌词");
    // 第一次轻量加载走完三个平台（网易云、QQ 音乐、酷狗），补读详情后又补了一轮在线请求
    expect(mocks.matchByQuery.mock.calls.length).toBeGreaterThan(3);
  });
});
