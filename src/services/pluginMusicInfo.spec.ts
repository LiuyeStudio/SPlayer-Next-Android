import { describe, expect, it } from "vitest";
import type { Track } from "@shared/types/player";
import {
  buildPluginMusicInfo,
  flattenPluginOrigin,
  resolveLxQuality,
  unwrapPluginTrackId,
} from "./pluginMusicInfo";

/** 构造一条用于取址的曲目 */
const trackOf = (patch: Partial<Track> = {}): Track => ({
  id: "186016",
  source: "netease",
  title: "晴天",
  artists: [{ id: "6452", name: "周杰伦" }],
  album: { id: "18875", name: "叶惠美" },
  duration: 269_000,
  ...patch,
});

describe("resolveLxQuality", () => {
  it("按宿主档位取默认音质串", () => {
    expect(resolveLxQuality("lq")).toBe("128k");
    expect(resolveLxQuality("hq")).toBe("320k");
    expect(resolveLxQuality("lossless")).toBe("flac");
    expect(resolveLxQuality("hi-res")).toBe("flac24bit");
    expect(resolveLxQuality(undefined)).toBe("320k");
  });

  it("脚本只声明 128k/flac 时不把 320k 透传下去", () => {
    expect(resolveLxQuality("hq", ["128k", "flac"])).toBe("128k");
    expect(resolveLxQuality("sq", ["128k", "flac"])).toBe("128k");
    expect(resolveLxQuality("lossless", ["128k", "flac"])).toBe("flac");
  });

  it("请求档位高于全部声明时取最低音质", () => {
    expect(resolveLxQuality("hi-res", ["128k", "flac"])).toBe("flac");
  });

  it("声明里已有请求档位时原样返回", () => {
    expect(resolveLxQuality("hq", ["128k", "320k", "flac"])).toBe("320k");
  });
});

describe("buildPluginMusicInfo", () => {
  it("网易云按 id 补 songmid/songId 与音质结构", () => {
    const info = buildPluginMusicInfo(trackOf(), "wy", "hq");
    expect(info.songmid).toBe("186016");
    expect(info.songId).toBe("186016");
    expect(info.singer).toBe("周杰伦");
    expect(info.interval).toBe("04:29");
    expect(info.types).toEqual(["320k"]);
    expect(info.albumId).toBe("18875");
  });

  it("QQ 音乐补 strMediaMid/mediaMid/mid/albumMid 并保留数字 songId", () => {
    const info = buildPluginMusicInfo(
      trackOf({
        id: "0039MnYb0qxYhV",
        extId: "97773",
        mediaId: "003Qui1q2u1Zho",
        source: "qqmusic",
        album: { id: "000MkMni19ClKG", name: "叶惠美" },
      }),
      "tx",
      "lossless",
    );
    expect(info.songmid).toBe("0039MnYb0qxYhV");
    expect(info.songId).toBe("97773");
    expect(info.strMediaMid).toBe("003Qui1q2u1Zho");
    expect(info.mediaMid).toBe("003Qui1q2u1Zho");
    expect(info.mid).toBe("0039MnYb0qxYhV");
    expect(info.albumMid).toBe("000MkMni19ClKG");
    const types = info._types as Record<string, { hash?: string }>;
    expect(types.flac.hash).toBe("003Qui1q2u1Zho");
  });

  it("酷狗把 id 当作 hash 并补 albumAudioId", () => {
    const hash = "48C685F679FFC7CF08B8A8341CA9DB44";
    const info = buildPluginMusicInfo(
      trackOf({ id: hash, extId: "79360569", source: "kugou" }),
      "kg",
      "lossless",
    );
    expect(info.hash).toBe(hash);
    expect(info.albumAudioId).toBe("79360569");
    const types = info._types as Record<string, { hash?: string }>;
    expect(types.flac.hash).toBe(hash);
  });

  it("插件来源展开候选项里的原始字段", () => {
    const musicInfo = {
      id: "51685512",
      name: "晴天",
      rid: "51685512",
      musicrid: "MUSIC_51685512",
      extra: { copyrightId: "600575000001" },
    };
    const info = buildPluginMusicInfo(
      trackOf({ id: "51685512", source: "plugin" }),
      "kw",
      "hq",
      musicInfo,
    );
    expect(info.rid).toBe("51685512");
    expect(info.musicrid).toBe("MUSIC_51685512");
    expect(info.copyrightId).toBe("600575000001");
  });

  it("时长无效时不产出 interval，多歌手用斜杠连接", () => {
    const info = buildPluginMusicInfo(
      trackOf({
        duration: 0,
        artists: [{ name: "周杰伦" }, { name: "费玉清" }],
      }),
      "wy",
      "hq",
    );
    expect(info.interval).toBeNull();
    expect(info.singer).toBe("周杰伦/费玉清");
  });
});

describe("flattenPluginOrigin", () => {
  it("extra 里的字段回到顶层且候选自身字段优先", () => {
    expect(
      flattenPluginOrigin({
        id: "1",
        name: "晴天",
        rid: "1",
        extra: { rid: "2", copyrightId: "3" },
      }),
    ).toEqual({ copyrightId: "3", rid: "1", id: "1", name: "晴天" });
  });

  it("缺省时返回空对象", () => {
    expect(flattenPluginOrigin(undefined)).toEqual({});
  });
});

describe("unwrapPluginTrackId", () => {
  it("还原宿主拼出来的插件曲目 id", () => {
    expect(unwrapPluginTrackId("plugin:huanyin:wy:186016")).toBe("186016");
    expect(unwrapPluginTrackId("plugin:huanyin:tx:0039MnYb0qxYhV")).toBe("0039MnYb0qxYhV");
  });

  it("源内 id 自带冒号时整体保留", () => {
    expect(unwrapPluginTrackId("plugin:p1:kg:aa%3Abb")).toBe("aa:bb");
  });

  it("普通 id 原样返回", () => {
    expect(unwrapPluginTrackId("186016")).toBe("186016");
    expect(unwrapPluginTrackId("plugin:p1")).toBe("plugin:p1");
  });

  it("取址时不会把复合 id 写进 musicInfo", () => {
    const info = buildPluginMusicInfo(trackOf({ id: "plugin:p1:wy:186016" }), "wy", "hq");
    expect(info.id).toBe("186016");
    expect(info.songmid).toBe("186016");
    expect(info.songId).toBe("186016");
  });
});
