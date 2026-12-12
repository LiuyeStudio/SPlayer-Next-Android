import { describe, expect, it } from "vitest";
import { resolveToastBottom } from "./toastPlacement";

describe("提示底部定位", () => {
  it("列表页让开播放条", () => {
    expect(resolveToastBottom({ bar: 64, progress: null })).toBe(76);
  });

  it("全屏播放页落在进度条上方", () => {
    expect(resolveToastBottom({ bar: 64, progress: 120 })).toBe(130);
  });

  it("没有播放条时贴近底部", () => {
    expect(resolveToastBottom({ bar: 0, progress: null })).toBe(12);
  });

  it("锚点异常为负时仍落到最低间距", () => {
    expect(resolveToastBottom({ bar: -20, progress: null })).toBe(12);
  });
});
