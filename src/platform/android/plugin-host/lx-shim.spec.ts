import { describe, expect, it, vi } from "vitest";
import type { PluginAction } from "@shared/types/plugin";
import { buildLxShim } from "./lx-shim";

/** 测试里用到的 lx 成员 */
interface LxLike {
  on: (name: string, handler: (payload: unknown) => unknown) => Promise<void>;
  send: (name: string, data?: Record<string, unknown>) => Promise<void>;
  request: (
    url: string,
    options: Record<string, unknown> | undefined,
    callback: (err: Error | null, response?: Record<string, unknown>, body?: unknown) => void,
  ) => () => void;
}

/** splayer.request 的桩签名 */
type RequestStub = (
  target: string,
  options: Record<string, unknown>,
) => Promise<{ status: number; headers: Record<string, string>; body: unknown }>;

/** 声明了 musicUrl 的音源，qualitys 用来验证降级 */
const SOURCES = {
  wy: { name: "网易云音乐", actions: ["musicUrl"], qualitys: ["128k", "320k", "flac"] },
  tx: { name: "QQ音乐", actions: ["musicUrl"], qualitys: ["128k", "320k", "flac"] },
};

/**
 * 搭一个只含必需依赖的垫片
 * @param request - splayer.request 桩
 * @returns lx 成员、动作处理器表与请求桩
 */
const createHarness = (request?: RequestStub) => {
  const stub = request ?? vi.fn<RequestStub>(async () => ({ status: 200, headers: {}, body: "" }));
  const handlers = new Map<PluginAction, (params: unknown) => unknown>();
  const shim = buildLxShim({
    source: "// harness\n",
    splayer: { request: stub },
    handlers,
    onSources: () => {},
    onUpdateAvailable: () => {},
    warn: () => {},
  });
  return { lx: shim.lx as unknown as LxLike, handlers, request: stub };
};

/**
 * 完成脚本握手并拿到 musicUrl 处理器
 * @param lx - lx 垫片
 * @param handlers - 动作处理器表
 * @returns musicUrl 处理器
 */
const handshake = async (lx: LxLike, handlers: Map<PluginAction, (params: unknown) => unknown>) => {
  await lx.send("inited", { sources: SOURCES });
  const handler = handlers.get("musicUrl");
  expect(handler).toBeTypeOf("function");
  return handler as (params: unknown) => Promise<unknown>;
};

describe("buildLxShim musicUrl", () => {
  it("按脚本声明的音质白名单降级 hi-res", async () => {
    const { lx, handlers } = createHarness();
    const calls: Array<Record<string, unknown>> = [];
    void lx.on("request", (payload) => {
      calls.push(payload as Record<string, unknown>);
      return "https://cdn.example.com/a.mp3";
    });
    const musicUrl = await handshake(lx, handlers);

    const result = await musicUrl({
      source: "wy",
      quality: "hi-res",
      musicInfo: { songmid: "186016" },
    });

    expect(result).toEqual({ url: "https://cdn.example.com/a.mp3" });
    const info = calls[0].info as Record<string, unknown>;
    expect(info.type).toBe("flac");
    expect((info.musicInfo as Record<string, unknown>).types).toEqual(["flac"]);
  });

  it("保留脚本需要的标识字段，不把 songId 覆盖成 songmid", async () => {
    const { lx, handlers } = createHarness();
    const calls: Array<Record<string, unknown>> = [];
    void lx.on("request", (payload) => {
      calls.push(payload as Record<string, unknown>);
      return { url: "https://cdn.example.com/a.mp3" };
    });
    const musicUrl = await handshake(lx, handlers);

    await musicUrl({
      source: "tx",
      quality: "hq",
      musicInfo: { songmid: "0039MnYb0qxYhV", songId: "97773", strMediaMid: "003Qui1q2u1Zho" },
    });

    const passed = (calls[0].info as { musicInfo: Record<string, unknown> }).musicInfo;
    expect(passed.songId).toBe("97773");
    expect(passed.strMediaMid).toBe("003Qui1q2u1Zho");
    expect(passed.mediaMid).toBe("003Qui1q2u1Zho");
    const types = passed._types as Record<string, { hash?: string }>;
    expect(types["320k"].hash).toBe("003Qui1q2u1Zho");
  });

  it("脚本没有注册 request 处理器时抛 NOT_READY", async () => {
    const { lx, handlers } = createHarness();
    const musicUrl = await handshake(lx, handlers);
    await expect(
      musicUrl({ source: "wy", quality: "hq", musicInfo: { songmid: "186016" } }),
    ).rejects.toThrow(/not registered the request handler/);
  });

  it("把宿主的复合曲目 id 还原成脚本认识的标识", async () => {
    const { lx, handlers } = createHarness();
    const calls: Array<Record<string, unknown>> = [];
    void lx.on("request", (payload) => {
      calls.push(payload as Record<string, unknown>);
      return "https://cdn.example.com/a.mp3";
    });
    const musicUrl = await handshake(lx, handlers);

    await musicUrl({
      source: "wy",
      quality: "hq",
      musicInfo: { id: "plugin:p1:wy:186016", songmid: "plugin:p1:wy:186016" },
    });

    const passed = (calls[0].info as { musicInfo: Record<string, unknown> }).musicInfo;
    expect(passed.songmid).toBe("186016");
    expect(passed.songId).toBe("186016");
  });
});

describe("buildLxShim musicSearch", () => {
  /** 一条带取址标识的搜索结果 */
  const ENTRY = {
    id: "186016",
    name: "晴天",
    singer: "周杰伦",
    album: "叶惠美",
    hash: "HASH_186016",
    interval: 269,
  };

  /**
   * 让脚本同时处理搜索与取址
   * @param lx - lx 垫片
   * @param calls - 记录收到的请求
   */
  const stubScript = (lx: LxLike, calls: Array<Record<string, unknown>>) => {
    void lx.on("request", (payload) => {
      const request = payload as { action?: string };
      calls.push(request as Record<string, unknown>);
      if (request.action === "search") return { list: [ENTRY] };
      return "https://cdn.example.com/a.mp3";
    });
  };

  it("用脚本认识的 search 动作名并带上关键词与分页", async () => {
    const { lx, handlers } = createHarness();
    const calls: Array<Record<string, unknown>> = [];
    stubScript(lx, calls);
    await handshake(lx, handlers);
    const search = handlers.get("musicSearch") as (
      params: unknown,
    ) => Promise<{ list: Array<Record<string, unknown>> }>;

    const result = await search({ source: "mg", keyword: "晴天", page: 1, limit: 10 });

    expect(calls[0].action).toBe("search");
    const info = calls[0].info as Record<string, unknown>;
    expect(info.keyword).toBe("晴天");
    expect(info.text).toBe("晴天");
    expect(info.pagesize).toBe(10);
    expect(result.list[0].name).toBe("晴天");
  });

  it("搜索结果的取址标识放进 extra，取址时补齐宿主没带的字段", async () => {
    const { lx, handlers } = createHarness();
    const calls: Array<Record<string, unknown>> = [];
    stubScript(lx, calls);
    const musicUrl = await handshake(lx, handlers);
    const search = handlers.get("musicSearch") as (
      params: unknown,
    ) => Promise<{ list: Array<Record<string, unknown>> }>;

    const result = await search({ source: "wy", keyword: "晴天", page: 1, limit: 10 });
    expect((result.list[0].extra as Record<string, unknown>).hash).toBe("HASH_186016");

    await musicUrl({ source: "wy", quality: "hq", musicInfo: { songmid: "186016" } });

    const passed = (calls[1].info as { musicInfo: Record<string, unknown> }).musicInfo;
    expect(passed.hash).toBe("HASH_186016");
  });
});

describe("buildLxShim lx.request", () => {
  it("未指定 responseType 时按文本回传", async () => {
    const request = vi.fn<RequestStub>(async () => ({
      status: 200,
      headers: { "content-type": "application/json" },
      body: '{"code":200}',
    }));
    const { lx, handlers } = createHarness(request);
    let received: unknown;
    void lx.on(
      "request",
      () =>
        new Promise<string>((resolve) => {
          lx.request("https://example.com/api", {}, (_err, _response, body) => {
            received = body;
            resolve("https://cdn.example.com/a.mp3");
          });
        }),
    );
    const musicUrl = await handshake(lx, handlers);
    await musicUrl({ source: "wy", quality: "hq", musicInfo: { songmid: "186016" } });

    expect(request.mock.calls[0][1].responseType).toBe("text");
    expect(received).toBe('{"code":200}');
  });

  it("responseType 为 json 时回传解析后的对象", async () => {
    const request = vi.fn<RequestStub>(async () => ({
      status: 200,
      headers: {},
      body: { code: 200 },
    }));
    const { lx, handlers } = createHarness(request);
    let received: unknown;
    void lx.on(
      "request",
      () =>
        new Promise<string>((resolve) => {
          lx.request(
            "https://example.com/api",
            { responseType: "json" },
            (_err, _response, body) => {
              received = body;
              resolve("https://cdn.example.com/a.mp3");
            },
          );
        }),
    );
    const musicUrl = await handshake(lx, handlers);
    await musicUrl({ source: "wy", quality: "hq", musicInfo: { songmid: "186016" } });

    expect(request.mock.calls[0][1].responseType).toBe("json");
    expect(received).toEqual({ code: 200 });
  });

  it("指定的请求头与表单体一起下发", async () => {
    const request = vi.fn<RequestStub>(async () => ({ status: 200, headers: {}, body: "" }));
    const { lx, handlers } = createHarness(request);
    void lx.on(
      "request",
      () =>
        new Promise<string>((resolve) => {
          lx.request(
            "https://example.com/api",
            {
              method: "post",
              form: { id: "186016" },
              headers: { Referer: "https://music.163.com" },
            },
            () => resolve("https://cdn.example.com/a.mp3"),
          );
        }),
    );
    const musicUrl = await handshake(lx, handlers);
    await musicUrl({ source: "wy", quality: "hq", musicInfo: { songmid: "186016" } });

    const options = request.mock.calls[0][1];
    expect(options.method).toBe("POST");
    expect(options.body).toBe("id=186016");
    const headers = options.headers as Record<string, string>;
    expect(headers.Referer).toBe("https://music.163.com");
    expect(headers["content-type"]).toBe("application/x-www-form-urlencoded");
  });
});

describe("buildLxShim 事件", () => {
  it("收下 showConfigView，不对脚本抛未处理拒绝", async () => {
    const { lx } = createHarness();
    await expect(lx.on("showConfigView", () => {})).resolves.toBeUndefined();
    await expect(lx.send("showConfigView", {})).resolves.toBeUndefined();
  });

  it("未知事件仍然拒绝", async () => {
    const { lx } = createHarness();
    await expect(lx.on("unknownEvent", () => {})).rejects.toThrow(/not supported/);
  });
});
