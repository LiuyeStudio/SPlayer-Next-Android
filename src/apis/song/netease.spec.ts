import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";
import { ErrorCode } from "@shared/types/errors";
import { classifyNeteasePlayUrl, resolveNeteaseUrl } from "./netease";

const requestedAt = 1_700_000_000_000;

describe("官方播放地址分类", () => {
  it("正常返回地址时按 expi 推算刷新时间", () => {
    expect(
      classifyNeteasePlayUrl(
        { url: "https://m/song.mp3", code: 200, fee: 0, expi: 1200 },
        requestedAt,
      ),
    ).toEqual({
      available: true,
      url: "https://m/song.mp3",
      isTrial: false,
      refreshAt: requestedAt + 1_200_000,
    });
  });

  it("带 freeTrialInfo 时标记为试听", () => {
    expect(
      classifyNeteasePlayUrl(
        {
          url: "https://m/trial.mp3",
          code: 200,
          fee: 1,
          expi: 1200,
          freeTrialInfo: { start: 0, end: 30 },
        },
        requestedAt,
      ),
    ).toMatchObject({ available: true, isTrial: true });
  });

  it.each([
    ["地址为空且 fee=1", { url: null, code: 200, fee: 1 }],
    ["地址为空且 fee=4", { url: null, code: 200, fee: 4 }],
    ["地址为空且 code=403", { url: null, code: 403, fee: 0 }],
    ["code=403 时下发的占位地址不可播", { url: "https://m/denied.mp3", code: 403, fee: 1 }],
  ])("%s 判为需要会员", (_name, item) => {
    expect(classifyNeteasePlayUrl(item, requestedAt)).toEqual({
      available: false,
      errorCode: ErrorCode.NETEASE_VIP_REQUIRED,
    });
  });

  it("无版权判为暂无可用音源", () => {
    expect(classifyNeteasePlayUrl({ url: null, code: 404, fee: 0 }, requestedAt)).toEqual({
      available: false,
      errorCode: ErrorCode.NETEASE_UNAVAILABLE,
    });
  });

  it("响应为空判为暂无可用音源", () => {
    expect(classifyNeteasePlayUrl(undefined, requestedAt)).toEqual({
      available: false,
      errorCode: ErrorCode.NETEASE_UNAVAILABLE,
    });
  });
});

describe("解析播放地址走官方接口", () => {
  const track: Track = {
    id: "123456",
    title: "七里香",
    source: "netease",
    artists: [{ name: "周杰伦" }],
    duration: 299_000,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("VIP 曲目返回会员错误码而不是可播地址", async () => {
    const call = vi.fn(async () => ({
      status: 200,
      ok: true,
      body: { code: 200, data: [{ id: 123456, url: null, code: 403, fee: 1 }] },
    }));
    Object.assign(window, { api: { apis: { call } } });

    const result = await resolveNeteaseUrl(track, "hq");

    expect(call).toHaveBeenCalledExactlyOnceWith("netease", "song_url", {
      id: "123456",
      level: "exhigh",
    });
    expect(result).toEqual({ available: false, errorCode: ErrorCode.NETEASE_VIP_REQUIRED });
  });
});
