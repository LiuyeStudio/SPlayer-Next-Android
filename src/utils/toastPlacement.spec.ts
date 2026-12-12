import { describe, expect, it } from "vitest";
import { resolveToastBottom } from "./toastPlacement";

describe("提示底部定位", () => {
  it("落在进度条上方", () => {
    expect(resolveToastBottom(120)).toBe(130);
  });

  it("没有进度条锚点时落在固定的兜底档", () => {
    expect(resolveToastBottom(null)).toBe(90);
  });

  it("锚点为 0 时仍保留与进度条的间距", () => {
    expect(resolveToastBottom(0)).toBe(10);
  });
});
