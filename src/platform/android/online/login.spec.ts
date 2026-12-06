import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({
  openNeteaseLogin: vi.fn(),
  setCookies: vi.fn(async (_options: Record<string, unknown>) => undefined),
  request: vi.fn(),
  clearCookies: vi.fn(async () => undefined),
}));

const callNetease = vi.hoisted(() => vi.fn());

vi.mock("../plugins/http", () => ({ httpPlugin: http }));
vi.mock("./netease/api", () => ({ callNetease }));
vi.mock("./plugin/provider", () => ({ callPluginPlatform: vi.fn() }));

import { createOnlineApisApi } from "./index";
import { LOGIN_ERROR, loginErrorKey } from "./login-errors";

/** 已登录的账号接口响应 */
const loggedInBody = {
  code: 200,
  account: { id: 1, anonimous: false },
  profile: { userId: 1, nickname: "测试用户" },
};

/** 未登录的账号接口响应，网易云用 200 + null 表示匿名 */
const anonymousBody = { code: 200, account: null, profile: null };

describe("Android 网易云登录", () => {
  const api = createOnlineApisApi();

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    http.openNeteaseLogin.mockReset();
    http.setCookies.mockReset().mockResolvedValue(undefined);
    http.request.mockReset();
    callNetease.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** 等待校验重试跑完，返回登录结果 */
  const runLogin = async () => {
    const promise = api.openLoginWeb("netease");
    await vi.advanceTimersByTimeAsync(10_000);
    return promise;
  };

  it("用户返回登录页时返回 canceled", async () => {
    http.openNeteaseLogin.mockResolvedValue({ canceled: true });
    await expect(api.openLoginWeb("netease")).resolves.toEqual({
      ok: false,
      error: LOGIN_ERROR.canceled,
    });
  });

  it("回传的凭据缺少 MUSIC_U 时按没有凭据处理", async () => {
    http.openNeteaseLogin.mockResolvedValue({ cookie: "NMTID=abc; os=android" });
    const result = await api.openLoginWeb("netease");
    expect(result).toMatchObject({ ok: false, error: LOGIN_ERROR.noCredential });
    expect(http.setCookies).not.toHaveBeenCalled();
  });

  it("凭据写入 cookie 罐失败时返回 storage", async () => {
    http.openNeteaseLogin.mockResolvedValue({ cookie: "MUSIC_U=token; __csrf=csrf" });
    http.setCookies.mockRejectedValue(new Error("磁盘已满"));
    const result = await api.openLoginWeb("netease");
    expect(result).toMatchObject({ ok: false, error: LOGIN_ERROR.storage, detail: "磁盘已满" });
  });

  it("账号接口认出登录态时直接成功", async () => {
    http.openNeteaseLogin.mockResolvedValue({ cookie: "MUSIC_U=token; __csrf=csrf" });
    http.request.mockResolvedValue({ status: 200, body: JSON.stringify(loggedInBody) });
    const result = await runLogin();
    expect(result).toEqual({ ok: true });
    expect(http.request).toHaveBeenCalledWith(expect.objectContaining({ method: "POST" }));
  });

  it("服务端明确答复未登录时返回 verify-failed", async () => {
    http.openNeteaseLogin.mockResolvedValue({ cookie: "MUSIC_U=token" });
    http.request.mockResolvedValue({ status: 200, body: JSON.stringify(anonymousBody) });
    callNetease.mockResolvedValue({ status: 200, body: anonymousBody });
    const result = await runLogin();
    expect(result).toMatchObject({ ok: false, error: LOGIN_ERROR.verifyFailed });
  });

  it("两条探测链路都不可用时交给账号状态接口裁决", async () => {
    http.openNeteaseLogin.mockResolvedValue({ cookie: "MUSIC_U=token" });
    http.request.mockRejectedValue(new Error("网络不可用"));
    callNetease.mockRejectedValue(new Error("weapi 不可用"));
    const result = await runLogin();
    expect(result).toEqual({ ok: true });
  });

  it("QQ 音乐与酷狗不支持账号登录", async () => {
    await expect(api.openLoginWeb("qqmusic")).resolves.toMatchObject({
      ok: false,
      error: LOGIN_ERROR.unsupported,
    });
    await expect(api.setCookie("kugou", "MUSIC_U=token")).resolves.toMatchObject({
      ok: false,
      error: LOGIN_ERROR.unsupported,
    });
    expect(http.openNeteaseLogin).not.toHaveBeenCalled();
  });

  it("手动 cookie 缺少 MUSIC_U 时拒绝写入", async () => {
    await expect(api.setCookie("netease", "NMTID=abc")).resolves.toMatchObject({
      ok: false,
      error: LOGIN_ERROR.noCredential,
    });
    expect(http.setCookies).not.toHaveBeenCalled();
  });
});

describe("登录失败错误码", () => {
  it("错误码映射到 i18n 键", () => {
    expect(loginErrorKey(LOGIN_ERROR.noCredential)).toBe("login.errorNoCredential");
    expect(loginErrorKey(LOGIN_ERROR.verifyFailed)).toBe("login.errorVerifyFailed");
    expect(loginErrorKey(LOGIN_ERROR.unsupported)).toBe("login.errorUnsupported");
  });

  it("取消与桌面端的原始说明不翻译", () => {
    expect(loginErrorKey(LOGIN_ERROR.canceled)).toBeNull();
    expect(loginErrorKey("登录状态校验失败")).toBeNull();
  });
});
