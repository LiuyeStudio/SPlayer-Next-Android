/**
 * 酷狗搜索与取址的单元测试
 *
 * 响应样本取自真实接口结构（已删掉与映射无关的字段），
 * 原生 HTTP 插件被打桩，断言签名参数、路由头与字段映射本身
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("../../plugins/http", () => ({ httpPlugin: { request: requestMock } }));

import { kgSearch } from "./endpoints/search";
import { kgSongUrl } from "./endpoints/songUrl";

/**
 * 让下一次插件请求返回指定响应
 * @param body - 响应体
 */
const respond = (body: unknown): void => {
  requestMock.mockResolvedValue({ status: 200, body: JSON.stringify(body) });
};

/** 取最近一次请求的参数 */
const lastRequest = (): {
  url: URL;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
} => {
  const call = requestMock.mock.calls.at(-1)?.[0] as {
    url: string;
    headers: Record<string, string>;
    body?: string;
  };
  return {
    url: new URL(call.url),
    headers: call.headers,
    body: call.body ? (JSON.parse(call.body) as Record<string, unknown>) : undefined,
  };
};

/** mobilecdn 单曲样本 */
const MOBILE_RESPONSE = {
  status: 1,
  error_code: 0,
  data: {
    total: 1,
    info: [
      {
        hash: "abc",
        audio_id: 123,
        album_audio_id: 456,
        songname: "晴天",
        singername: "周杰伦、方文山",
        album_id: "789",
        album_name: "叶惠美",
        duration: 269,
        filesize: 4300000,
        "320hash": "hash320",
        "320filesize": 10000000,
        sqhash: "hashsq",
        sqfilesize: 30000000,
        pay_type: 3,
        privilege: 10,
        feetype: 1,
        trans_param: {
          union_cover: "http://imge.kugou.com/soft/collection/{size}/1.jpg",
          songname_suffix: "",
        },
        group: [{ hash: "abc", audio_id: 123, songname: "晴天", duration: 269 }],
      },
    ],
  },
};

describe("酷狗搜索", () => {
  beforeEach(() => requestMock.mockReset());

  it("单曲搜索映射音质分级、歌手与封面", async () => {
    respond(MOBILE_RESPONSE);
    const result = await kgSearch({ keywords: "周杰伦", type: 0, page: 1, limit: 20 });

    expect(result.body).toMatchObject({ code: 200, total: 1 });
    expect(result.body.songs).toEqual([
      expect.objectContaining({
        hash: "abc",
        audioId: 123,
        albumAudioId: 456,
        name: "晴天",
        artist: "周杰伦 / 方文山",
        album: "叶惠美",
        duration: 269000,
        qualities: ["128k", "320k", "flac"],
        sizes: { "128k": 4300000, "320k": 10000000, flac: 30000000 },
        hashes: { "128k": "abc", "320k": "hash320", flac: "hashsq" },
        cover: "https://imge.kugou.com/soft/collection/300/1.jpg",
        coverOriginal: "https://imge.kugou.com/soft/collection/480/1.jpg",
      }),
    ]);

    const { url } = lastRequest();
    expect(url.host).toBe("mobilecdn.kugou.com");
    expect(url.searchParams.get("pagesize")).toBe("20");
  });

  it("mobilecdn 失败时改用 songsearch 兜底", async () => {
    requestMock.mockResolvedValueOnce({ status: 200, body: "not json" }).mockResolvedValueOnce({
      status: 200,
      body: JSON.stringify({
        data: {
          total: 1,
          lists: [
            {
              Audioid: 1,
              SongName: "夜的第七章",
              Singers: [{ id: 1, name: "周杰伦" }],
              AlbumName: "依然范特西",
              AlbumID: 2,
              Duration: 273,
              FileHash: "legacyhash",
              FileSize: 4000000,
              HQFileHash: "legacyhq",
              HQFileSize: 9000000,
              PayType: 0,
              Privilege: 8,
            },
          ],
        },
      }),
    });

    const result = await kgSearch({ keywords: "周杰伦", type: 0 });
    expect(result.body.songs).toEqual([
      expect.objectContaining({
        hash: "legacyhash",
        name: "夜的第七章",
        artist: "周杰伦",
        album: "依然范特西",
        duration: 273000,
        qualities: ["128k", "320k"],
      }),
    ]);
    const { url } = lastRequest();
    expect(url.host).toBe("songsearch.kugou.com");
  });

  it("专辑搜索带上路由头与签名", async () => {
    respond({
      status: 1,
      error_code: 0,
      data: {
        total: 1,
        lists: [
          {
            albumid: 1,
            albumname: "叶惠美",
            singer: "周杰伦",
            img: "http://x/{size}.jpg",
            songcount: 11,
          },
        ],
      },
    });

    const result = await kgSearch({ keywords: "周杰伦", type: 8 });
    expect(result.body.albums).toEqual([
      expect.objectContaining({
        id: "1",
        name: "叶惠美",
        artist: "周杰伦",
        trackCount: 11,
        cover: "https://x/300.jpg",
      }),
    ]);

    const { url, headers } = lastRequest();
    expect(url.pathname).toBe("/v1/search/album");
    expect(url.searchParams.get("platform")).toBe("AndroidFilter");
    expect(url.searchParams.get("appid")).toBe("1005");
    expect(url.searchParams.get("dfid")).toBe("-");
    expect(url.searchParams.get("signature")).toMatch(/^[0-9a-f]{32}$/);
    expect(headers["x-router"]).toBe("complexsearch.kugou.com");
  });

  it("歌手搜索映射", async () => {
    respond({
      status: 1,
      error_code: 0,
      data: {
        total: 1,
        lists: [
          { AuthorId: 1, AuthorName: "周杰伦", Avatar: "http://x/{size}.jpg", AudioCount: 300 },
        ],
      },
    });
    const artists = await kgSearch({ keywords: "周杰伦", type: 9 });
    expect(artists.body.artists).toEqual([
      expect.objectContaining({ id: "1", name: "周杰伦", songCount: 300 }),
    ]);
    expect(lastRequest().url.pathname).toBe("/v1/search/author");
  });

  it("歌单搜索映射", async () => {
    respond({
      status: 1,
      error_code: 0,
      data: {
        total: 1,
        lists: [{ gid: "g1", specialname: "周杰伦精选", nickname: "某人", song_count: 20 }],
      },
    });
    const playlists = await kgSearch({ keywords: "周杰伦", type: 2 });
    expect(playlists.body.playlists).toEqual([
      expect.objectContaining({ id: "g1", name: "周杰伦精选", creator: "某人", trackCount: 20 }),
    ]);
    expect(lastRequest().url.pathname).toBe("/v1/search/special");
  });

  it("缺少关键词不发请求", async () => {
    const result = await kgSearch({ keywords: "" });
    expect(result.body).toMatchObject({ code: 400 });
    expect(requestMock).not.toHaveBeenCalled();
  });
});

describe("酷狗取址", () => {
  beforeEach(() => requestMock.mockReset());

  it("按档位从高到低降级，取到直链即返回", async () => {
    requestMock
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({ status: 1, errcode: 0, url: [] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({ status: 1, errcode: 0, url: [] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({
          status: 1,
          errcode: 0,
          url: ["https://trackercdn.kugou.com/128.mp3"],
          extName: "mp3",
        }),
      });

    const result = await kgSongUrl({ hash: "ABC", albumId: 1, audioId: 2, level: "lossless" });
    expect(result.body).toMatchObject({
      code: 200,
      data: { url: "https://trackercdn.kugou.com/128.mp3" },
    });
    expect((result.body.data as { quality: string }).quality).toBe("128");
    expect(requestMock).toHaveBeenCalledTimes(3);

    const { url, headers } = lastRequest();
    expect(url.searchParams.get("hash")).toBe("abc");
    expect(url.searchParams.get("quality")).toBe("128");
    expect(url.searchParams.get("album_audio_id")).toBe("2");
    expect(url.searchParams.get("key")).toMatch(/^[0-9a-f]{32}$/);
    expect(headers["x-router"]).toBe("trackercdn.kugou.com");
  });

  it("mp4 直链不算音频，继续降档直到全部落空", async () => {
    requestMock.mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        status: 1,
        errcode: 0,
        url: ["https://trackercdn.kugou.com/video.mp4"],
        extName: "mp4",
      }),
    });

    const result = await kgSongUrl({ hash: "abc", level: "lq" });
    expect(result.body.code).not.toBe(200);
    expect((result.body.message as string).length).toBeGreaterThan(0);
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it("上游错误码以异常抛出，交给调用方降级", async () => {
    requestMock.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ status: 0, errcode: 20010, error: "歌曲已下架", url: [] }),
    });
    await expect(kgSongUrl({ hash: "abc", level: "sq" })).rejects.toThrow(/20010/);
  });

  it("缺少 hash 直接返回 400", async () => {
    const result = await kgSongUrl({ hash: "" });
    expect(result.body).toMatchObject({ code: 400 });
    expect(requestMock).not.toHaveBeenCalled();
  });
});
