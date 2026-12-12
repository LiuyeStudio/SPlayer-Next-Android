import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateEvent } from "@shared/types/update";

const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  openExternal: vi.fn(),
  channel: vi.fn(),
}));

vi.mock("@/apis/github", () => ({ getLatestReleaseDetail: mocks.detail }));
vi.mock("@/utils/url", () => ({ openExternal: mocks.openExternal }));
vi.mock("./settings-store", () => ({ getConfigValue: mocks.channel }));

/** 仓库地址与版本号都来自构建期注入，断言跟着注入值走 */
const REPO_URL = __APP_REPO_URL__;
/** 比当前版本高一档的版本号，避免版本号变动后断言失效 */
const NEWER_VERSION = `${__APP_VERSION__}.1`;
const RELEASE_URL = `${REPO_URL}/releases/tag/v${NEWER_VERSION}`;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.channel.mockReturnValue("stable");
});

/** 建好实例并收集推送事件 */
const setup = async () => {
  const { createUpdateApi } = await import("./update-api");
  const api = createUpdateApi();
  const events: UpdateEvent[] = [];
  api.onEvent((event) => events.push(event));
  return { api, events };
};

describe("Android 更新检查", () => {
  it("有新版时推送 available 并带上说明与发布页", async () => {
    mocks.detail.mockResolvedValue({
      version: NEWER_VERSION,
      url: RELEASE_URL,
      notes: "## 中文",
      publishedAt: "2026-12-12T07:10:18Z",
    });
    const { api, events } = await setup();
    const state = await api.check(false);

    expect(state.phase).toBe("available");
    expect(state.mode).toBe("external");
    expect(state.meta).toEqual({
      version: NEWER_VERSION,
      releaseNotes: "## 中文",
      releaseDate: "2026-12-12T07:10:18Z",
      size: 0,
      releaseUrl: RELEASE_URL,
    });
    expect(events.map((event) => event.notification)).toEqual([undefined, "available"]);
    expect(events.every((event) => !event.manual)).toBe(true);
  });

  it("已是最新时推送 upToDate 且不带 meta", async () => {
    mocks.detail.mockResolvedValue({
      version: __APP_VERSION__,
      url: RELEASE_URL,
      notes: "",
      publishedAt: "",
    });
    const { api, events } = await setup();
    const state = await api.check(false);

    expect(state.phase).toBe("upToDate");
    expect(state.meta).toBeNull();
    expect(events.map((event) => event.notification)).toEqual([undefined, "upToDate"]);
  });

  it("请求失败时推送 error 并清空 meta", async () => {
    mocks.detail.mockResolvedValue(null);
    const { api, events } = await setup();
    const state = await api.check(false);

    expect(state.phase).toBe("error");
    expect(state.meta).toBeNull();
    expect(state.error?.source).toBe("check");
    expect(events.map((event) => event.notification)).toEqual([undefined, "error"]);
  });

  it("手动检查把 manual 透传给提示层", async () => {
    mocks.detail.mockResolvedValue({
      version: __APP_VERSION__,
      url: RELEASE_URL,
      notes: "",
      publishedAt: "",
    });
    const { api, events } = await setup();
    await api.check(true);

    expect(events[1].manual).toBe(true);
  });

  it("打开下载页优先用发布页地址，缺 meta 时回落到 releases 列表", async () => {
    mocks.detail.mockResolvedValue({
      version: NEWER_VERSION,
      url: RELEASE_URL,
      notes: "",
      publishedAt: "",
    });
    const { api } = await setup();
    await api.openDownloadPage();
    expect(mocks.openExternal).toHaveBeenLastCalledWith(`${REPO_URL}/releases`);

    await api.check(false);
    await api.openDownloadPage();
    expect(mocks.openExternal).toHaveBeenLastCalledWith(RELEASE_URL);
  });
});
