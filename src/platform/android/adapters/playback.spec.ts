import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ErrorCode } from "@shared/types/errors";

/** 流媒体解析函数返回的真实地址与鉴权头 */
const resolvedSource = {
  url: "https://media.test/track.mp3",
  headers: { Authorization: "MediaBrowser Token=abc" },
  mediaSourceId: "ms-1",
  sessionId: "session-1",
};

/** 上报事件里本用例关心的字段 */
interface ReportedEvent {
  event: string;
  reason?: string;
  paused: boolean;
}

const resolveStreamingPlaybackSource = vi.fn(async () => resolvedSource);
const reportStreamingPlayback = vi.fn(async (_source: string, _report: ReportedEvent) => undefined);

vi.mock("./streaming", () => ({
  resolveStreamingPlaybackSource: () => resolveStreamingPlaybackSource(),
  reportStreamingPlayback: (source: string, report: ReportedEvent) =>
    reportStreamingPlayback(source, report),
}));

const playerPlugin = {
  load: vi.fn(async (options: { token: string }) => ({
    duration: 180_000,
    sampleRate: 44_100,
    token: options.token,
    format: "mp3",
  })),
  seek: vi.fn(async () => undefined),
  play: vi.fn(async () => undefined),
  pause: vi.fn(async () => undefined),
  stop: vi.fn(async () => undefined),
  extractMetadata: vi.fn(async () => null),
  getStatus: vi.fn(async () => ({
    state: "playing",
    position: 0,
    duration: 180_000,
    volume: 1,
    token: "1",
  })),
};

vi.mock("../plugins/player", () => ({
  playerPlugin,
  onPlayerEvent: () => () => undefined,
}));

vi.mock("../plugins/http", () => ({
  httpPlugin: { request: vi.fn(), clearCookies: vi.fn() },
}));

// 原生预置下一项依赖完整 store（settings/status/media），单测里只关心适配器接线
vi.mock("./nativeNextItem", () => ({
  armNativeNextItem: vi.fn(),
  clearNativeNextItem: vi.fn(),
  installNativeNextItemWatchers: vi.fn(),
}));

/**
 * 取一份干净的播放 API
 *
 * 适配器把当前流媒体会话保存在模块作用域，测试之间必须重置模块否则会串味
 * @returns 新建的PlayerApi
 */
const createApi = async () => {
  vi.resetModules();
  const { createPlayerApi } = await import("./playback");
  return createPlayerApi();
};

describe("Android 播放适配器的流媒体接线", () => {
  beforeEach(() => {
    // 适配器会读写队列与状态 store，每个用例都给一份干净的 Pinia
    setActivePinia(createPinia());
    vi.clearAllMocks();
    resolveStreamingPlaybackSource.mockResolvedValue(resolvedSource);
  });

  it("装载前把 streaming:// 换成真实地址并透传鉴权头", async () => {
    const api = await createApi();
    const result = await api.load("streaming://server-a/track-1", { autoPlay: false });

    expect(result.success).toBe(true);
    expect(resolveStreamingPlaybackSource).toHaveBeenCalledOnce();
    expect(playerPlugin.load).toHaveBeenCalledWith(
      expect.objectContaining({
        url: resolvedSource.url,
        headers: resolvedSource.headers,
        autoPlay: false,
      }),
    );
    expect(reportStreamingPlayback).toHaveBeenCalledWith(
      "streaming://server-a/track-1",
      expect.objectContaining({
        event: "start",
        sessionId: "session-1",
        mediaSourceId: "ms-1",
        paused: true,
      }),
    );
  });

  it("暂停、恢复与停止各自上报对应事件", async () => {
    const api = await createApi();
    await api.load("streaming://server-a/track-1", { autoPlay: true });
    await api.pause();
    await api.play();
    await api.stop();

    const events = reportStreamingPlayback.mock.calls.map((call) => {
      const report = call[1];
      return `${report.event}:${report.reason ?? "-"}:${report.paused}`;
    });
    expect(events).toEqual([
      "start:-:false",
      "progress:Pause:true",
      "progress:Unpause:false",
      "stop:-:true",
    ]);
  });

  it("解析失败时不装载原生播放器并返回失败", async () => {
    resolveStreamingPlaybackSource.mockRejectedValue(new Error("流媒体账号或地址已更新"));
    const api = await createApi();
    const result = await api.load("streaming://server-a/track-1");

    expect(result.success).toBe(false);
    expect(result.success === false ? result.error : "").toBe("流媒体账号或地址已更新");
    expect(playerPlugin.load).not.toHaveBeenCalled();
  });

  it("本地文件不触发流媒体解析", async () => {
    const api = await createApi();
    await api.load("/storage/emulated/0/Music/a.flac");

    expect(resolveStreamingPlaybackSource).not.toHaveBeenCalled();
    expect(reportStreamingPlayback).not.toHaveBeenCalled();
  });
});

describe("原生播放失败归类", () => {
  it("音源地址被服务端拒绝时归为可换源的取址失败", async () => {
    playerPlugin.load.mockRejectedValueOnce(
      new Error("[HttpStatus:403] ERROR_CODE_IO_BAD_HTTP_STATUS: Source error"),
    );
    const api = await createApi();
    const result = await api.load("https://m/dead.mp3");

    expect(result.success).toBe(false);
    expect(result.success === false ? result.error : "").toBe(ErrorCode.MEDIA_URL_REJECTED);
  });
});
