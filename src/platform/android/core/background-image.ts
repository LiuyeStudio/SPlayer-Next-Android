import { putAsset, clearAssets } from "./asset-db";
import { pickFile } from "./file-transfer";

/** 背景图长边上限，兼顾清晰度与 localStorage 配额 */
const MAX_EDGE = 2048;
/** JPEG 压缩质量 */
const JPEG_QUALITY = 0.85;
/** IndexedDB 中的资源键 */
const ASSET_KEY = "background";

/**
 * 选择背景图并压缩为 data URL
 *
 * 主题 store 会把 `imageBackground.src` 一起持久化到 localStorage，
 * blob URL 刷新即失效，因此这里返回自包含的 data URL；
 * 压缩后的 Blob 同时存入 IndexedDB，供后续清理与复用
 * @returns 可直接用于 `<img src>` 或 CSS background 的地址，取消时为 null
 */
export const pickBackgroundImage = async (): Promise<string | null> => {
  const file = await pickFile("image/*");
  if (!file) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      throw new Error("无法创建画布上下文");
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
    });
    if (blob)
      await putAsset(ASSET_KEY, blob).catch((error: unknown) => {
        console.warn("[android] 保存背景图资源失败", error);
      });
    return dataUrl;
  } catch (error) {
    // 解码失败（格式不支持或损坏）与取消一样返回 null，调用方只需处理"没有图"
    console.warn("[android] 处理背景图失败", error);
    return null;
  }
};

/**
 * 清空背景图相关资源
 */
export const clearBackgroundImages = async (): Promise<void> => {
  await clearAssets().catch((error: unknown) => {
    console.warn("[android] 清空背景图资源失败", error);
  });
};
