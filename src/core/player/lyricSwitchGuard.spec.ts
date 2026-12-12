import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track, TrackDetail, TrackSource } from "@shared/types/player";
import { useMediaStore } from "@/stores/media";

vi.mock("@/services/lyric/preload", () => ({
  consumePreloadedLyric: () => ({ hit: false, lyric: null }),
}));

const mockResolveOnlineByPreference = vi.fn();
const mockResolveTTMLOverlay = vi.fn();
const mockResolveUserLyric = vi.fn();
const mockResolvePluginLyric = vi.fn();
const mockResolveStreamingByPreference = vi.fn();

vi.mock("@/services/lyric/resolve", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/lyric/resolve")>();
  return {
    ...actual,
    resolveOnlineByPreference: (...args: unknown[]) => mockResolveOnlineByPreference(...args),
    resolveTTMLOverlay: (...args: unknown[]) => mockResolveTTMLOverlay(...args),
    resolveUserLyric: (...args: unknown[]) => mockResolveUserLyric(...args),
    resolvePluginLyric: (...args: unknown[]) => mockResolvePluginLyric(...args),
    resolveStreamingByPreference: (...args: unknown[]) => mockResolveStreamingByPreference(...args),
  };
});

import { loadForTrack } from "@/services/lyric/loader";

const createTrack = (id: string, source: TrackSource = "netease"): Track => ({
  id,
  source,
  title: `Song ${id}`,
  artists: [{ id: "a1", name: "Artist" }],
  duration: 180_000,
});

/** 带上内嵌歌词的曲目详情，用于确认换曲后详情不会跨曲留存 */
const createDetail = (content: string): TrackDetail =>
  ({
    embeddedLyric: content,
    externalLyrics: [],
  }) as unknown as TrackDetail;

const mockWindowApi = {
  player: {
    readLyricFile: vi.fn().mockResolvedValue({ success: false, data: null }),
  },
  nowPlaying: {
    update: vi.fn(),
    updatePlaybackState: vi.fn(),
    updateLyricLine: vi.fn(),
  },
  desktopLyric: { onConfigChange: vi.fn(() => () => {}) },
  taskbarLyric: { onConfigChange: vi.fn(() => () => {}) },
  dynamicIsland: { onConfigChange: vi.fn(() => () => {}) },
  window: {
    onDesktopLyricVisibilityChange: vi.fn(() => () => {}),
    onDynamicIslandVisibilityChange: vi.fn(() => () => {}),
    onTaskbarLyricVisibilityChange: vi.fn(() => () => {}),
    isDesktopLyricOpen: vi.fn().mockResolvedValue(false),
    isDynamicIslandOpen: vi.fn().mockResolvedValue(false),
    isTaskbarLyricOpen: vi.fn().mockResolvedValue(false),
  },
  plugins: { matchLyric: vi.fn() },
};

describe("换曲时的歌词守卫", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mockResolveOnlineByPreference.mockResolvedValue(null);
    mockResolveTTMLOverlay.mockResolvedValue(null);
    mockResolveUserLyric.mockResolvedValue(null);
    mockResolvePluginLyric.mockResolvedValue(null);
    mockResolveStreamingByPreference.mockResolvedValue(null);
    // @ts-expect-error test mock
    window.api = mockWindowApi;
  });

  it("换曲瞬间清空上一首的歌词与详情，同一曲目的状态更新不清空", () => {
    const media = useMediaStore();
    const trackA = createTrack("song_A");
    media.setTrack(trackA, createDetail("[00:01.00]歌曲A的内嵌歌词"));
    media.setLyric({ source: "online", format: "lrc" }, { content: "[00:01.00]歌曲A的歌词" });
    expect(media.parsedLyric).toHaveLength(1);
    expect(media.detail).not.toBeNull();
    expect(media.lyricMatchesTrack).toBe(true);

    // 收藏状态回写等原地更新不能把正在展示的歌词清掉
    media.setTrack({ ...trackA, favorite: true });
    expect(media.parsedLyric).toHaveLength(1);
    expect(media.detail).not.toBeNull();

    media.setTrack(createTrack("song_B"));
    expect(media.activeLyric).toBeNull();
    expect(media.lyricContent).toBeNull();
    expect(media.parsedLyric).toHaveLength(0);
    // 上一首的内嵌歌词与同名歌词文件都属于上一首，不能留给下一首用
    expect(media.detail).toBeNull();
    expect(media.lyricMatchesTrack).toBe(false);
  });

  it("曲目被替换后，上一首迟到的在线歌词不得落库", async () => {
    const media = useMediaStore();
    let resolveSongA!: (value: unknown) => void;
    const pendingA = new Promise((resolve) => {
      resolveSongA = resolve;
    });
    mockResolveOnlineByPreference.mockImplementation(async (track: Track) =>
      track.id === "song_A" ? pendingA : null,
    );

    media.track = createTrack("song_A");
    const loading = loadForTrack(null);
    await vi.waitFor(() => expect(mockResolveOnlineByPreference).toHaveBeenCalledOnce());

    // 原生推进一类路径直接换了曲目，但没有重新发起加载，token 保持不变
    media.setTrack(createTrack("song_B"));
    resolveSongA({
      source: { source: "online", format: "qrc", platform: "qqmusic" },
      input: { content: "[1000,1000]歌曲A迟到的歌词(1000,1000)" },
    });
    await loading;

    expect(media.track?.id).toBe("song_B");
    expect(media.activeLyric).toBeNull();
    expect(media.parsedLyric).toHaveLength(0);
  });

  it("同 id 不同 serverRevision 视为不同曲目，上一首的结果同样作废", async () => {
    const media = useMediaStore();
    let resolveSongA!: (value: unknown) => void;
    const pendingA = new Promise((resolve) => {
      resolveSongA = resolve;
    });
    mockResolveStreamingByPreference.mockImplementation(async () => pendingA);

    const trackA: Track = {
      ...createTrack("shared", "streaming"),
      serverId: "server-1",
      serverRevision: 1,
    };
    media.track = trackA;
    const loading = loadForTrack(null);
    await vi.waitFor(() => expect(mockResolveStreamingByPreference).toHaveBeenCalledOnce());

    // 换账号或换服务器后同名歌曲的 id 完全相同，只有代次变了
    media.setTrack({ ...trackA, serverRevision: 2 });
    resolveSongA({
      source: { source: "online", format: "lrc", platform: "netease" },
      input: { content: "[00:01.00]旧代次的歌词" },
    });
    await loading;

    expect(media.track?.serverRevision).toBe(2);
    expect(media.activeLyric).toBeNull();
  });

  it("同一 CUE 文件的两个分轨 id 相同时仍按不同曲目清空歌词", () => {
    const media = useMediaStore();
    const cueTrackA: Track = {
      ...createTrack("cue-track", "local"),
      path: "D:/music/album.flac",
      cuePath: "D:/music/album.cue",
      cueStartMs: 0,
      cueEndMs: 120_000,
    };
    media.setTrack(cueTrackA, createDetail("[00:01.00]第一轨的内嵌歌词") as unknown as TrackDetail);
    media.setLyric({ source: "embedded", format: "lrc" }, { content: "[00:01.00]第一轨的歌词" });
    expect(media.parsedLyric).toHaveLength(1);

    media.setTrack({ ...cueTrackA, cueStartMs: 120_000, cueEndMs: 240_000 });

    expect(media.activeLyric).toBeNull();
    expect(media.detail).toBeNull();
  });

  it("屏幕上残留的上一首同平台歌词不会让新曲被判成已提交", async () => {
    const media = useMediaStore();
    // 直接写 store，模拟歌词没能随换曲清空的极端情况
    media.track = createTrack("song_A");
    media.setLyric(
      { source: "online", format: "lrc", platform: "netease" },
      { content: "[00:01.00]歌曲A的歌词" },
    );
    media.track = createTrack("song_B");
    expect(media.lyricMatchesTrack).toBe(false);

    mockResolveOnlineByPreference.mockResolvedValue({
      source: { source: "online", format: "lrc", platform: "netease" },
      input: { content: "[00:01.00]歌曲B的歌词" },
    });
    await loadForTrack(null);

    expect(media.activeLyric).toMatchObject({ source: "online", format: "lrc" });
    expect(media.parsedLyric[0]?.words[0]?.word).toContain("歌曲B的歌词");
  });
});
