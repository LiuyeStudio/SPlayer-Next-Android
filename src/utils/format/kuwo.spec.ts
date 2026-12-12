import { describe, expect, it } from "vitest";
import type { KwRawSong } from "@shared/types/platform/kuwo";
import { kwParseQualities, kwSongToTrack, kwSongsToTracks } from "./kuwo";

const rawSong = (patch: Partial<KwRawSong> = {}): KwRawSong => ({
  MUSICRID: "MUSIC_118990",
  SONGNAME: "晴天",
  NAME: "晴天-周杰伦",
  ARTIST: "周杰伦&杨瑞代",
  ARTISTID: "336&1234",
  ALBUM: "叶惠美",
  ALBUMID: "1763",
  DURATION: "269",
  N_MINFO:
    "level:ff,bitrate:2000,format:flac,size:34.55Mb;level:p,bitrate:320,format:mp3,size:11.42Mb;" +
    "level:h,bitrate:128,format:mp3,size:4.57Mb",
  web_albumpic_short: "120/s4s11/89/774616642.jpg",
  ...patch,
});

describe("KW 音质串解析", () => {
  it("按档位由强到弱归并，并换算文件大小", () => {
    const entries = kwParseQualities(rawSong().N_MINFO);

    expect(entries.map((entry) => entry.type)).toEqual(["flac24bit", "320k", "128k"]);
    expect(entries[0]).toMatchObject({ bitRate: 2000, codec: "flac" });
    expect(entries[0].fileSize).toBe(Math.round(34.55 * 1024 ** 2));
  });

  it("缺失或无法解析时返回空数组", () => {
    expect(kwParseQualities(undefined)).toEqual([]);
    expect(kwParseQualities("level:p,format:mp3")).toEqual([]);
  });
});

describe("KW 歌曲到 Track", () => {
  it("去掉 MUSIC_ 前缀并保留取址需要的字段", () => {
    const track = kwSongToTrack(rawSong());

    expect(track.id).toBe("118990");
    expect(track.source).toBe("kuwo");
    expect(track.title).toBe("晴天");
    expect(track.artists).toEqual([
      { id: "336", name: "周杰伦" },
      { id: "1234", name: "杨瑞代" },
    ]);
    expect(track.album).toMatchObject({ id: "1763", name: "叶惠美" });
    expect(track.duration).toBe(269000);
    expect(track.fileSize).toBe(Math.round(34.55 * 1024 ** 2));
    expect(track.quality).toMatchObject({ codec: "flac", bitsPerSample: 24, sampleRate: 96000 });
    expect(track.cover).toBe("https://img2.kuwo.cn/star/albumcover/300/s4s11/89/774616642.jpg");
  });

  it("歌手数量与 id 数量不一致时用名字兜底", () => {
    const track = kwSongToTrack(rawSong({ ARTISTID: "336" }));

    expect(track.artists.map((artist) => artist.id)).toEqual(["周杰伦", "杨瑞代"]);
  });

  it("按付费信息映射会员与数字专辑", () => {
    expect(kwSongToTrack(rawSong({ payInfo: { feeType: { vip: 1 } } })).fee).toBe(1);
    expect(kwSongToTrack(rawSong({ payInfo: { paytype: 2 } })).fee).toBe(4);
    expect(kwSongToTrack(rawSong()).fee).toBe(0);
  });

  it("没有封面路径时封面为空", () => {
    expect(kwSongToTrack(rawSong({ web_albumpic_short: "" })).cover).toBeUndefined();
  });
});

describe("KW 批量映射", () => {
  it("空列表返回空数组", () => {
    expect(kwSongsToTracks(undefined)).toEqual([]);
  });
});
