import type { Track } from "@shared/types/player";
import { describe, expect, it } from "vitest";
import { aggregateLibraryStats } from "./libraryStats";

/**
 * 构造测试曲目
 * @param overrides - 需要覆盖的曲目字段
 * @returns 曲目
 */
const makeTrack = (overrides: Partial<Track>): Track => ({
  id: "1",
  source: "local",
  title: "曲目",
  artists: [{ name: "歌手" }],
  duration: 180000,
  ...overrides,
});

describe("曲库统计聚合", () => {
  it("空曲库返回全零指标", () => {
    expect(aggregateLibraryStats([])).toEqual({
      trackCount: 0,
      albumCount: 0,
      artistCount: 0,
      totalDurationMs: 0,
      totalFileSize: 0,
      codecs: [],
    });
  });

  it("专辑与歌手按名称去重，多歌手曲目各自计数", () => {
    const stats = aggregateLibraryStats([
      makeTrack({
        id: "1",
        album: { name: "专辑 A" },
        artists: [{ name: "歌手 A" }, { name: "歌手 B" }],
      }),
      makeTrack({ id: "2", album: { name: "专辑 A" }, artists: [{ name: "歌手 B" }] }),
      makeTrack({ id: "3", album: { name: "专辑 B" }, artists: [{ name: "歌手 A" }] }),
    ]);
    expect(stats.trackCount).toBe(3);
    expect(stats.albumCount).toBe(2);
    expect(stats.artistCount).toBe(2);
  });

  it("缺失专辑名与空歌手名不参与去重", () => {
    const stats = aggregateLibraryStats([
      makeTrack({ id: "1", artists: [{ name: "" }] }),
      makeTrack({ id: "2", artists: [] }),
    ]);
    expect(stats.trackCount).toBe(2);
    expect(stats.albumCount).toBe(0);
    expect(stats.artistCount).toBe(0);
  });

  it("总时长与总体积求和，缺失体积按 0 计", () => {
    const stats = aggregateLibraryStats([
      makeTrack({ id: "1", duration: 180000, fileSize: 1024 }),
      makeTrack({ id: "2", duration: 240000 }),
    ]);
    expect(stats.totalDurationMs).toBe(420000);
    expect(stats.totalFileSize).toBe(1024);
  });

  it("音质分布按次数倒序，编解码器名统一小写", () => {
    const stats = aggregateLibraryStats([
      makeTrack({
        id: "1",
        quality: {
          codec: "FLAC",
          sampleRate: 44100,
          channels: 2,
          bitsPerSample: 16,
          bitRate: 900000,
        },
      }),
      makeTrack({
        id: "2",
        quality: {
          codec: "flac",
          sampleRate: 44100,
          channels: 2,
          bitsPerSample: 16,
          bitRate: 900000,
        },
      }),
      makeTrack({
        id: "3",
        quality: {
          codec: "mp3",
          sampleRate: 44100,
          channels: 2,
          bitsPerSample: 16,
          bitRate: 320000,
        },
      }),
      makeTrack({ id: "4" }),
    ]);
    expect(stats.codecs).toEqual([
      { codec: "flac", count: 2 },
      { codec: "mp3", count: 1 },
    ]);
  });
});
