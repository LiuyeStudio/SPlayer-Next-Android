/**
 * 酷狗签名工具的单元测试
 *
 * 期望值由独立实现（node:crypto 的 MD5 加桌面版同样的拼接顺序）算出后固化，
 * 用来锁定盐值、键序与设备 MID 的算法细节
 */

import { describe, expect, it } from "vitest";
import { getDeviceMid, signKey, signatureAndroidParams } from "./crypto";
import { KG_DEVICE_GUID } from "./config";

describe("酷狗签名", () => {
  it("设备 MID 是 GUID 的 MD5 转成十进制", () => {
    expect(getDeviceMid()).toBe("313977252576711075203126132950927082200");
    expect(getDeviceMid()).toBe(getDeviceMid());
    expect(KG_DEVICE_GUID).toBe("splayer-next-kugou-device-mid");
  });

  it("按排序后的键值拼接计算 Android 签名", () => {
    expect(signatureAndroidParams({ b: 1, a: "x" }, '{"x":1}')).toBe(
      "cf4b09bb7e684b52cd126e7a80b35e1c",
    );
  });

  it("取址 key 由 hash、盐、appid、mid 与 userid 拼接", () => {
    expect(signKey("hash")).toBe("8b21ca99f56a31887eb1e1cfb69a055f");
    expect(signKey("hash", 0)).toBe(signKey("hash", 0));
    expect(signKey("hash", 123)).not.toBe(signKey("hash"));
  });

  it("数组参数按 JSON 序列化参与签名", () => {
    expect(signatureAndroidParams({ qualities: ["128", "320"] })).toMatch(/^[0-9a-f]{32}$/);
    expect(signatureAndroidParams({ qualities: ["128", "320"] })).not.toBe(
      signatureAndroidParams({ qualities: ["128"] }),
    );
  });
});
