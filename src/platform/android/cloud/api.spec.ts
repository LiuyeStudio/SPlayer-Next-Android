import { describe, expect, it, vi } from "vitest";
import { CLOUD_UPLOAD_UNSUPPORTED_CODE, createCloudApi } from "./api";

describe("Android 云盘上传分组", () => {
  it("选择文件返回空列表，不会把用户引向必然失败的上传", async () => {
    const api = createCloudApi();
    await expect(api.pickSongs()).resolves.toEqual([]);
  });

  it("上传返回带错误码的显式失败，不伪造成功", async () => {
    const api = createCloudApi();
    await expect(api.uploadSong("android-upload://1", "upload-1")).resolves.toEqual({
      success: false,
      instant: false,
      errorCode: CLOUD_UPLOAD_UNSUPPORTED_CODE,
    });
  });

  it("每次上传返回独立结果对象，调用方改动不会污染下一次", async () => {
    const api = createCloudApi();
    const first = await api.uploadSong("android-upload://1", "upload-1");
    first.success = true;
    const second = await api.uploadSong("android-upload://2", "upload-2");
    expect(second.success).toBe(false);
  });

  it("进度订阅返回可重复调用的退订函数，且不会触发回调", () => {
    const api = createCloudApi();
    const listener = vi.fn();
    const unsubscribe = api.onUploadProgress(listener);
    expect(typeof unsubscribe).toBe("function");
    expect(() => {
      unsubscribe();
      unsubscribe();
    }).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});
