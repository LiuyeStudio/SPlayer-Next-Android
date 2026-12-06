import { beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("./transport", () => transport);

import { callNetease } from "./api";

describe("Android 网易云接口分发", () => {
  beforeEach(() => {
    transport.request.mockReset();
    transport.request.mockResolvedValue({ status: 200, body: { code: 200, data: [] } });
  });

  it("song_url 直接调用官方取址接口，不经过音源插件", async () => {
    await callNetease("song_url", { id: "123456", level: "exhigh" });

    expect(transport.request).toHaveBeenCalledExactlyOnceWith(
      "/api/song/enhance/player/url/v1",
      { ids: "[123456]", level: "exhigh", encodeType: "flac" },
      { crypto: "eapi" },
    );
  });

  it("song_url_v1 与 song_url 走同一实现", async () => {
    await callNetease("song_url_v1", { id: "123456", level: "lossless" });

    expect(transport.request).toHaveBeenCalledExactlyOnceWith(
      "/api/song/enhance/player/url/v1",
      { ids: "[123456]", level: "lossless", encodeType: "flac" },
      { crypto: "eapi" },
    );
  });

  it("支持 /api/ 开头的原始路径", async () => {
    await callNetease("/api/song/enhance/player/url/v1", { ids: "[1]", level: "standard" });

    expect(transport.request).toHaveBeenCalledExactlyOnceWith("/api/song/enhance/player/url/v1", {
      ids: "[1]",
      level: "standard",
    });
  });

  it("未注册的接口名直接报错", async () => {
    await expect(callNetease("not_registered")).rejects.toThrow(
      "Android 暂不支持该接口：not_registered",
    );
    expect(transport.request).not.toHaveBeenCalled();
  });
});
