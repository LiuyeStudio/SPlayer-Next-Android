import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
  seek: vi.fn(),
  stop: vi.fn(),
  loadForTrack: vi.fn(),
  readTrackDetail: vi.fn(),
  nowPlayingUpdate: vi.fn(),
}));

/** loadForTrack 调用时刻的 media.track，用于确认重拉的是接管后的曲目 */
const loadedTrackIds: string[] = [];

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
    system: { cache: { songCache: { enabled: false } }, player: { rememberLastTrack: true } },
    lyric: { cjkTransform: "none" },
  }),
}));
vi.mock("@/stores/plugins", () => ({ usePluginsStore: () => ({ list: [] }) }));
vi.mock("@/stores/streaming", () => ({ useStreamingStore: vi.fn() }));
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
vi.mock("@/services/lyric/loader", () => ({
  beginLoad: vi.fn(),
  loadForTrack: mocks.loadForTrack,
  watchLyricPreference: vi.fn(),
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
    id: "current",
    title: "上一首",
    source: "netease",
    artists: [{ name: "测试歌手" }],
    duration: 180000,
  },
  {
    id: "next",
    title: "下一首",
    source: "netease",
    artists: [{ name: "测试歌手" }],
    duration: 240000,
  },
  {
    id: "local-dup",
    title: "本地同名曲目",
    source: "local",
    path: "D:/music/dup.flac",
    artists: [{ name: "测试歌手" }],
    duration: 200000,
  },
];

/** 本地曲目详情：内嵌歌词用来确认详情不会串到另一首曲目上 */
const localDetail = {
  embeddedLyric: "[00:01.00]本地曲目的内嵌歌词",
  externalLyrics: [],
};

let player: typeof import("./index");
let status: ReturnType<typeof import("@/stores/status").useStatusStore>;
let media: ReturnType<typeof import("@/stores/media").useMediaStore>;

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  const { createPinia, setActivePinia } = await import("pinia");
  setActivePinia(createPinia());
  Object.assign(window, {
    api: {
      player: {
        load: mocks.load,
        play: mocks.play,
        pause: mocks.pause,
        seek: mocks.seek,
        stop: mocks.stop,
        readTrackDetail: mocks.readTrackDetail,
      },
      download: { lookup: async () => null },
      nowPlaying: { update: mocks.nowPlayingUpdate },
    },
  });
  mocks.seek.mockResolvedValue({ success: true });
  const queue = await import("@/stores/queue");
  queue.setQueue(tracks);
  status = (await import("@/stores/status")).useStatusStore();
  media = (await import("@/stores/media")).useMediaStore();
  loadedTrackIds.length = 0;
  mocks.loadForTrack.mockImplementation(() => {
    loadedTrackIds.push(media.track?.id ?? "");
  });
  media.setTrack(tracks[0]!);
  media.setLyric({ source: "online", format: "lrc" }, { content: "[00:01.00]上一首的歌词" });
  status.playIndex = 0;
  status.state = "playing";
  status.duration = 180000;
  player = await import("./index");
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("接管原生推进时的曲目身份校验", () => {
  it("队列下标已对齐但 track 仍停在上一首时，仍按新曲接管并重拉歌词", async () => {
    // 下标已经指到 next，但 store 里的曲目还是上一首
    status.playIndex = 1;

    await player.adoptNativeAdvance("next");

    expect(status.playIndex).toBe(1);
    expect(media.track?.id).toBe("next");
    expect(media.activeLyric).toBeNull();
    expect(mocks.loadForTrack).toHaveBeenCalledExactlyOnceWith(null);
    expect(loadedTrackIds).toEqual(["next"]);
  });

  it("队列下标与 track 都已对齐时不重复接管，避免清掉正在加载的新歌词", async () => {
    status.playIndex = 1;
    media.setTrack(tracks[1]!);

    await player.adoptNativeAdvance("next");

    expect(mocks.loadForTrack).not.toHaveBeenCalled();
    expect(status.playIndex).toBe(1);
    expect(media.track?.id).toBe("next");
  });

  it("详情读取期间换成同一 id 的另一首曲目时，旧详情与旧歌词都不再落库", async () => {
    let resolveDetail!: (value: unknown) => void;
    mocks.readTrackDetail.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDetail = resolve;
        }),
    );
    status.playIndex = -1;

    const adopting = player.adoptNativeAdvance("local-dup");
    await vi.advanceTimersByTimeAsync(0);
    // 轻量路径先只走在线，读详情是第二步
    expect(mocks.loadForTrack).toHaveBeenCalledExactlyOnceWith(null);
    expect(mocks.readTrackDetail).toHaveBeenCalledOnce();

    // 读取期间换到同 id 但不同媒体代次的曲目
    media.setTrack({
      ...tracks[2]!,
      source: "streaming",
      serverId: "server-2",
      serverRevision: 3,
    });
    resolveDetail(localDetail);
    await adopting;

    expect(media.track).toMatchObject({
      id: "local-dup",
      source: "streaming",
      serverId: "server-2",
    });
    expect(mocks.loadForTrack).toHaveBeenCalledExactlyOnceWith(null);
    expect(media.detail).toBeNull();
  });
});
