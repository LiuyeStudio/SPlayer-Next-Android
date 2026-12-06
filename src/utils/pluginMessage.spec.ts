import { describe, expect, it } from "vitest";
import { formatElapsed, pluginErrorText, stripSpeculation } from "./pluginMessage";

describe("stripSpeculation", () => {
  it("截断「可能是」开头的推测尾句", () => {
    expect(stripSpeculation("获取链接失败，可能是该歌曲无版权或接口维护")).toBe("获取链接失败");
  });

  it("截断「也许」「估计」等推测尾句", () => {
    expect(stripSpeculation("接口返回异常；估计上游正在维护")).toBe("接口返回异常");
    expect(stripSpeculation("音源暂时不可用，也许过段时间会恢复")).toBe("音源暂时不可用");
  });

  it("截断「请稍后重试」这类安抚尾句，并兼容半角逗号", () => {
    expect(stripSpeculation("请求失败，请稍后重试")).toBe("请求失败");
    expect(stripSpeculation("网络错误,可能存在波动")).toBe("网络错误");
  });

  it("没有推测措辞时原样保留", () => {
    expect(stripSpeculation("获取链接失败")).toBe("获取链接失败");
    expect(stripSpeculation("  搜索无结果  ")).toBe("搜索无结果");
    expect(stripSpeculation("")).toBe("");
  });

  it("含箭头的操作指引不被截断", () => {
    const guide = "未配置ChKSz API Key，请打开设置→插件管理→ChKSz 音源→配置。";
    expect(stripSpeculation(guide)).toBe(guide);
  });
});

describe("pluginErrorText", () => {
  it("去掉 Electron IPC 前缀后仍剥掉推测尾句", () => {
    const error = new Error(
      "Error invoking remote method 'plugin:resolveUrl': Error: 获取链接失败，可能是该歌曲无版权或接口维护",
    );
    expect(pluginErrorText(error)).toBe("获取链接失败");
  });

  it("兼容非 Error 的错误负载", () => {
    expect(pluginErrorText({ code: "UNKNOWN", message: "取址失败，可能接口维护" })).toBe(
      "取址失败",
    );
    expect(pluginErrorText("未配置ChKSz API Key，请打开设置→插件管理→配置。")).toBe(
      "未配置ChKSz API Key，请打开设置→插件管理→配置。",
    );
  });
});

describe("formatElapsed", () => {
  it("不足 1 秒用毫秒", () => {
    expect(formatElapsed(0)).toBe("0ms");
    expect(formatElapsed(320)).toBe("320ms");
  });

  it("达到 1 秒用一位小数秒", () => {
    expect(formatElapsed(1234)).toBe("1.2s");
    expect(formatElapsed(20_000)).toBe("20.0s");
  });
});
