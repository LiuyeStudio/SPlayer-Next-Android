import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadRequest, DownloadTagOptions } from "@shared/types/download";
import type { Track } from "@shared/types/player";
import type { TagWriteOptions, TagWriteResult } from "../plugins/store";
import { buildTagPayload, coverSuffix, downloadCoverFile, writeDownloadTags } from "./downloadTags";

/** 原生写标签调用记录 */
const writeTags = vi.fn(async (_options: TagWriteOptions): Promise<TagWriteResult> => ({
  ok: true,
  container: "mp3",
  skipped: false,
  message: "",
}));
/** 原生删除文件调用记录 */
const remove = vi.fn(async (_options: { path: string }) => undefined);
/** 原生 HTTP 请求调用记录 */
const request = vi.fn(async (_options: unknown): Promise<{ savedPath: string | null }> => ({
  savedPath: null,
}));

vi.mock("../plugins/store", () => ({
  storePlugin: {
    writeTags: (options: TagWriteOptions) => writeTags(options),
    remove: (options: { path: string }) => remove(options),
  },
}));

vi.mock("../plugins/http", () => ({
  httpPlugin: { request: (options: unknown) => request(options) },
}));

// 失败路径会打告警日志，测试里静音避免刷屏
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

/** 下载目录里的临时音频路径 */
const STAGED_PATH = "/data/user/0/com.splayer.next/cache/song.mp3"; /** 封面下载后的缓存路径 */
const COVER_PATH = "/data/user/0/com.splayer.next/cache/download-cover-task-1.jpg";

/** 默认全部开启的写入选项 */
const allEnabled = (): DownloadTagOptions => ({
  embedCover: true,
  embedMeta: true,
  embedLyric: true,
  writeLrc: false,
  saveTtml: false,
});

/**
 * 构造测试曲目
 * @returns 带双歌手、专辑与序号信息的曲目
 */
const makeTrack = (): Track => ({
  id: "123",
  source: "netease",
  title: "七里香",
  artists: [{ name: "周杰伦" }, { name: "方文山" }],
  album: { id: "1", name: "七里香", artist: "周杰伦", year: 2004 },
  genre: "流行",
  track: 1,
  disc: 1,
  duration: 299000,
  cover: "https://cdn.example.com/cover.jpg",
});

/**
 * 构造下载请求
 * @param tagOptions - 写入选项
 * @param track - 曲目
 * @returns 下载请求
 */
const makeRequest = (
  tagOptions: DownloadTagOptions = allEnabled(),
  track: Track = makeTrack(),
): DownloadRequest => ({
  taskId: "task-1",
  track,
  qualityLevel: "hq",
  url: "https://cdn.example.com/song.mp3",
  coverUrl: "https://cdn.example.com/cover.jpg?param=300y300",
  lyricText: "[00:00.00]窗外的麻雀",
  tagOptions,
  usePlaybackForDownload: false,
  lyricFileFormat: "lrc",
});

describe("coverSuffix", () => {
  it("按扩展名取后缀并忽略查询串", () => {
    expect(coverSuffix("https://cdn.example.com/a.png?x=1")).toBe("png");
    expect(coverSuffix("https://cdn.example.com/a.JPEG#frag")).toBe("jpeg");
    expect(coverSuffix("https://cdn.example.com/a.webp")).toBe("webp");
  });

  it("无法识别时兜底 jpg", () => {
    expect(coverSuffix("https://cdn.example.com/cover")).toBe("jpg");
    expect(coverSuffix("https://cdn.example.com/a.gif")).toBe("jpg");
  });
});

describe("buildTagPayload", () => {
  it("按曲目组装文本标签", () => {
    const payload = buildTagPayload(makeRequest(), COVER_PATH);
    expect(payload).toEqual({
      title: "七里香",
      artist: "周杰伦/方文山",
      album: "七里香",
      albumArtist: "周杰伦",
      year: 2004,
      genre: "流行",
      trackNumber: 1,
      discNumber: 1,
      lyrics: "[00:00.00]窗外的麻雀",
      coverPath: COVER_PATH,
    });
  });

  it("曲目缺年份时回退专辑年份", () => {
    const track = { ...makeTrack(), year: undefined, album: { name: "无题", year: 1999 } };
    expect(buildTagPayload(makeRequest(allEnabled(), track), null)?.year).toBe(1999);
  });

  it("丢弃非正整数与空文本", () => {
    const track: Track = {
      ...makeTrack(),
      title: "  ",
      artists: [{ name: " " }],
      album: undefined,
      genre: " ",
      track: 0,
      disc: -1,
    };
    const payload = buildTagPayload(
      makeRequest({ ...allEnabled(), embedCover: false, embedLyric: false }, track),
      null,
    );
    expect(payload).toBeNull();
  });

  it("关闭元信息时只写封面", () => {
    const options = { ...allEnabled(), embedMeta: false, embedLyric: false };
    expect(buildTagPayload(makeRequest(options), COVER_PATH)).toEqual({ coverPath: COVER_PATH });
  });

  it("封面路径缺失时只写文本", () => {
    const payload = buildTagPayload(makeRequest(), null);
    expect(payload).not.toBeNull();
    expect(payload?.coverPath).toBeUndefined();
    expect(payload?.title).toBe("七里香");
  });

  it("全部关闭时返回 null", () => {
    const options = { ...allEnabled(), embedCover: false, embedMeta: false, embedLyric: false };
    expect(buildTagPayload(makeRequest(options), null)).toBeNull();
  });
});

describe("downloadCoverFile", () => {
  beforeEach(() => {
    writeTags.mockClear();
    remove.mockClear();
    request.mockClear();
    request.mockImplementation(async () => ({ savedPath: COVER_PATH }));
  });

  it("落盘封面并返回路径", async () => {
    await expect(downloadCoverFile("https://cdn.example.com/c.png", "task-1")).resolves.toBe(
      COVER_PATH,
    );
    expect(request).toHaveBeenCalledWith({
      url: "https://cdn.example.com/c.png",
      saveTo: { filename: "download-cover-task-1", suffix: "png" },
    });
  });

  it("非 http 地址与空地址直接跳过", async () => {
    await expect(downloadCoverFile("cover://local.png", "task-1")).resolves.toBeNull();
    await expect(downloadCoverFile(undefined, "task-1")).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("下载失败返回 null 而不抛错", async () => {
    request.mockImplementation(async () => {
      throw new Error("network");
    });
    await expect(downloadCoverFile("https://cdn.example.com/c.jpg", "task-1")).resolves.toBeNull();
  });
});

describe("writeDownloadTags", () => {
  beforeEach(() => {
    writeTags.mockClear();
    remove.mockClear();
    request.mockClear();
    writeTags.mockImplementation(async () => ({
      ok: true,
      container: "mp3",
      skipped: false,
      message: "",
    }));
    request.mockImplementation(async () => ({ savedPath: COVER_PATH }));
  });

  it("写入标签后清理临时封面", async () => {
    await expect(writeDownloadTags(STAGED_PATH, makeRequest())).resolves.toBe(true);
    expect(writeTags).toHaveBeenCalledTimes(1);
    expect(writeTags.mock.calls[0][0]).toMatchObject({
      path: STAGED_PATH,
      title: "七里香",
      coverPath: COVER_PATH,
    });
    expect(remove).toHaveBeenCalledWith({ path: COVER_PATH });
  });

  it("未开启任何写入选项时不调用原生", async () => {
    const options = { ...allEnabled(), embedCover: false, embedMeta: false, embedLyric: false };
    await expect(writeDownloadTags(STAGED_PATH, makeRequest(options))).resolves.toBe(true);
    expect(writeTags).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("封面失败仍写入文本标签", async () => {
    request.mockImplementation(async () => {
      throw new Error("network");
    });
    await expect(writeDownloadTags(STAGED_PATH, makeRequest())).resolves.toBe(true);
    const args = writeTags.mock.calls[0][0];
    expect(args.title).toBe("七里香");
    expect(args.coverPath).toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
  });

  it("原生返回失败时回传 false", async () => {
    writeTags.mockImplementation(async () => ({
      ok: false,
      container: "ogg",
      skipped: true,
      message: "容器不支持",
    }));
    await expect(writeDownloadTags(STAGED_PATH, makeRequest())).resolves.toBe(false);
    expect(remove).toHaveBeenCalledWith({ path: COVER_PATH });
  });

  it("原生抛错时回传 false", async () => {
    writeTags.mockImplementation(async () => {
      throw new Error("文件不存在");
    });
    await expect(writeDownloadTags(STAGED_PATH, makeRequest())).resolves.toBe(false);
  });
});
