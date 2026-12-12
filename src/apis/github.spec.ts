import { afterEach, describe, expect, it, vi } from "vitest";
import { getLatestRelease, getLatestReleaseDetail } from "./github";

const REPO = "https://github.com/LiuyeStudio/SPlayer-Next-Mobile";

const reply = (status: number, body: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getLatestRelease", () => {
  it("优先使用 releases/latest", async () => {
    const fetchMock = vi.fn(async (_url: string) =>
      reply(200, { tag_name: "v1.3.0", html_url: "u" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(getLatestRelease(REPO)).resolves.toEqual({ version: "1.3.0", url: "u" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://api.github.com/repos/LiuyeStudio/SPlayer-Next-Mobile/releases/latest",
    );
  });

  it("latest 404 时从发布列表挑最高版本", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      String(url).endsWith("/releases/latest")
        ? reply(404, { message: "Not Found" })
        : reply(200, [
            { tag_name: "v1.2.10", html_url: "a" },
            { tag_name: "v1.2.9", html_url: "b" },
            { tag_name: "v1.2.9-beta.1", html_url: "c" },
          ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(getLatestRelease(REPO)).resolves.toEqual({ version: "1.2.10", url: "a" });
  });

  it("网络失败返回 null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("boom");
      }),
    );
    await expect(getLatestRelease(REPO)).resolves.toBeNull();
  });
});

describe("getLatestReleaseDetail", () => {
  it("带上更新说明与发布时间", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        reply(200, {
          tag_name: "v1.3.0",
          html_url: "u",
          body: "## 中文",
          published_at: "2026-12-12T07:10:18Z",
        }),
      ),
    );
    await expect(getLatestReleaseDetail(REPO)).resolves.toEqual({
      version: "1.3.0",
      url: "u",
      notes: "## 中文",
      publishedAt: "2026-12-12T07:10:18Z",
    });
  });

  it("缺少说明与发布时间时回落空串", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply(200, { tag_name: "v1.3.0", html_url: "u" })),
    );
    await expect(getLatestReleaseDetail(REPO)).resolves.toEqual({
      version: "1.3.0",
      url: "u",
      notes: "",
      publishedAt: "",
    });
  });

  it("网络失败返回 null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("boom");
      }),
    );
    await expect(getLatestReleaseDetail(REPO)).resolves.toBeNull();
  });
});
