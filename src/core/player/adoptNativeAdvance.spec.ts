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

/** loadForTrack 调用时刻的 media.track，用于确认先换曲再拉歌词 */
const loadedTrackIds: string[] = [];

/** loadForTrack 调用时刻残留的歌词行数，用于确认上一首的歌词已在重拉前清空 */
const lyricCountsAtLoad: number[] = [];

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
    id: "local-next",
    title: "本地下一首",
    source: "local",
    path: "D:/music/local-next.flac",
    artists: [{ name: "测试歌手" }],
    duration: 200000,
  },
];

/** 本地曲目的详情：没有内嵌歌词，只有一个空的同名歌词列表 */
const localDetail = {
  embeddedLyric: null,
  externalLyrics: [],
  quality: null,
};

let player: typeof import("./index");
let events: typeof import("./events");
let playback: typeof import("@/services/playback");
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
  // 真实歌词服务会先清空上一首的歌词状态，这里只保留这一步语义
  loadedTrackIds.length = 0;
  mocks.loadForTrack.mockImplementation(() => {
    loadedTrackIds.push(media.track?.id ?? "");
    lyricCountsAtLoad.push(media.parsedLyric.length);
    media.resetLyricState();
  });
  media.setTrack(tracks[0]!);
  media.setLyric({ source: "online", format: "lrc" }, { content: "[00:01.00]上一首的歌词" });
  status.playIndex = 0;
  status.state = "playing";
  status.position = 179500;
  status.duration = 180000;
  playback = await import("@/services/playback");
  playback.setDuration(180000);
  playback.setCurrentTime(179500, { force: true });
  playback.setPlaying(true);
  player = await import("./index");
  events = await import("./events");
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("原生曲终自动推进的接管", () => {
  it("按新曲重拉歌词并复位进度，不重新装载", async () => {
    expect(media.parsedLyric).toHaveLength(1);

    await player.adoptNativeAdvance("next");

    expect(media.track?.id).toBe("next");
    expect(status.playIndex).toBe(1);
    expect(mocks.load).not.toHaveBeenCalled();
    expect(status.state).toBe("playing");
    expect(status.position).toBe(0);
    expect(status.duration).toBe(240000);
    expect(status.position).toBeLessThanOrEqual(status.duration);
    expect(playback.getCurrentTime()).toBeLessThan(1000);

    // 上一首的歌词被丢弃，并按新曲重新发起加载
    expect(mocks.loadForTrack).toHaveBeenCalledExactlyOnceWith(null);
    expect(loadedTrackIds).toEqual(["next"]);
    // 重拉之前歌词就已清空，通知栏标题不会停留在上一首的歌词行
    expect(lyricCountsAtLoad).toEqual([0]);
    expect(media.parsedLyric).toHaveLength(0);
    expect(media.activeLyric).toBeNull();
    // 远程曲目没有本地歌词可读，不能白读详情
    expect(mocks.readTrackDetail).not.toHaveBeenCalled();
    // 通知栏歌词与封面随 beforeLoad 的同步拿到新曲
    expect(mocks.nowPlayingUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        track: expect.objectContaining({ id: "next" }),
        lyric: [],
      }),
    );
  });

  it("上一首残留的 seek 目标不再吞掉新曲的位置推送", async () => {
    await player.seek(179000);
    expect(player.isSeeking()).toBe(true);

    await player.adoptNativeAdvance("next");

    expect(player.isSeeking()).toBe(false);
    await events.handleEvent({
      type: "position",
      data: { position: 0, duration: 240000 },
    });
    expect(status.position).toBeLessThan(1000);
    expect(status.duration).toBe(240000);
  });

  it("本地曲目轻量加载为空时补读详情重拉，把在线歌词补上", async () => {
    mocks.readTrackDetail.mockResolvedValue(localDetail);

    await player.adoptNativeAdvance("local-next");
    await vi.advanceTimersByTimeAsync(0);

    // 高频路径先只走在线与预载缓存，不读本地详情
    expect(mocks.loadForTrack).toHaveBeenNthCalledWith(1, null);
    // 轻量加载仍是空歌词时才按需补读一次详情，让内嵌歌词、同名歌词与在线重试都能进来
    expect(mocks.readTrackDetail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "local-next" }),
    );
    expect(mocks.loadForTrack).toHaveBeenNthCalledWith(2, localDetail);
    expect(mocks.loadForTrack).toHaveBeenCalledTimes(2);
  });

  it("本地曲目轻量加载已拿到歌词时不再白读详情", async () => {
    mocks.loadForTrack.mockImplementation(() => {
      loadedTrackIds.push(media.track?.id ?? "");
      lyricCountsAtLoad.push(media.parsedLyric.length);
      media.setLyric({ source: "online", format: "lrc" }, { content: "[00:01.00]在线歌词" });
    });

    await player.adoptNativeAdvance("local-next");
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.loadForTrack).toHaveBeenCalledExactlyOnceWith(null);
    expect(mocks.readTrackDetail).not.toHaveBeenCalled();
  });
});
