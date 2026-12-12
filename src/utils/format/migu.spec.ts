import { describe, expect, it } from "vitest";
import type { MgRawSong } from "@shared/types/platform/migu";
import { mgSongToTrack, mgSongsToTracks } from "./migu";

const rawSong = (patch: Partial<MgRawSong> = {}): MgRawSong => ({
  songId: "600929000000096577",
  copyrightId: "60054704965",
  name: "晴天",
  album: "叶惠美",
  albumId: "11170038",
  duration: 269,
  img1: "/data/oss/resource/cover/1.jpg",
  img2: "/data/oss/resource/cover/2.jpg",
  img3: "/data/oss/resource/cover/3.jpg",
  singerList: [{ id: "112", name: "周杰伦" }],
  audioFormats: [
    { formatType: "PQ", asize: "4500000" },
    { formatType: "ZQ24", asize: "12345678" },
    { formatType: "AV3A", asize: "9999999" },
  ],
  ...patch,
});

describe("MG 歌曲到 Track", () => {
  it("保留取址需要的 songId 与 copyrightId", () => {
    const track = mgSongToTrack(rawSong());

    expect(track.id).toBe("600929000000096577");
    expect(track.extId).toBe("60054704965");
    expect(track.source).toBe("migu");
    expect(track.title).toBe("晴天");
    expect(track.artists).toEqual([{ id: "112", name: "周杰伦" }]);
    expect(track.album).toMatchObject({ id: "11170038", name: "叶惠美" });
    expect(track.duration).toBe(269000);
  });

  it("取最强音质并忽略未收录的格式", () => {
    const track = mgSongToTrack(rawSong());

    expect(track.fileSize).toBe(12345678);
    expect(track.quality).toMatchObject({ codec: "flac", bitsPerSample: 24, sampleRate: 96000 });
  });

  it("只有普通音质时按码率给档位", () => {
    const track = mgSongToTrack(
      rawSong({ audioFormats: [{ formatType: "PQ", asize: "4500000" }] }),
    );

    expect(track.quality).toMatchObject({ codec: "mp3", bitRate: 128000, bitsPerSample: 16 });
  });

  it("没有可识别格式时不带音质", () => {
    const track = mgSongToTrack(rawSong({ audioFormats: [{ formatType: "AV3A" }] }));

    expect(track.quality).toBeUndefined();
    expect(track.fileSize).toBeUndefined();
  });

  it("相对封面路径补站点前缀，优先取最大尺寸", () => {
    expect(mgSongToTrack(rawSong()).cover).toBe(
      "https://d.musicapp.migu.cn/data/oss/resource/cover/3.jpg",
    );
    expect(mgSongToTrack(rawSong({ img3: "" })).cover).toBe(
      "https://d.musicapp.migu.cn/data/oss/resource/cover/2.jpg",
    );
    expect(
      mgSongToTrack(rawSong({ img1: "", img2: "", img3: "https://cdn.example.com/a.jpg" })).cover,
    ).toBe("https://cdn.example.com/a.jpg");
  });

  it("按标签映射会员曲目", () => {
    expect(mgSongToTrack(rawSong({ showTags: ["vip"] })).fee).toBe(1);
    expect(mgSongToTrack(rawSong({ restrictType: 1 })).fee).toBe(1);
    expect(mgSongToTrack(rawSong()).fee).toBe(0);
  });
});

describe("MG 批量映射", () => {
  it("空列表返回空数组", () => {
    expect(mgSongsToTracks(undefined)).toEqual([]);
  });
});
