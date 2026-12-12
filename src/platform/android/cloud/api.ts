import type { CloudUploadApi, CloudUploadResult } from "@shared/types/cloudUpload";

/**
 * 上传不可用的错误码
 *
 * 网易云云盘上传只认原始音频字节（先取 NOS token，再整段 POST 到 NOS 对象存储），
 * 而 Android 侧没有任何二进制上行通道：
 * - `SplayerHttpPlugin.kt:342` 的请求体取自 `call.getString("body")`，只能发文本
 * - 渲染层直连 NOS 会先被 CORS 预检拦下（见 docs/android/online.md）
 * 因此上传在能力位上保持关闭，这里给出显式的失败结果而不是伪造成功
 */
export const CLOUD_UPLOAD_UNSUPPORTED_CODE = -1;

/**
 * 上传不可用时的固定失败结果
 * @returns 与桌面端同形状的失败响应
 */
const unsupportedResult = (): CloudUploadResult => ({
  success: false,
  instant: false,
  errorCode: CLOUD_UPLOAD_UNSUPPORTED_CODE,
});

/**
 * Android 云盘上传分组
 *
 * 只服务 `window.api.cloud` 的接口形状：云盘列表、删除与纠错走 `window.api.apis`
 * 的 weapi 通道，不经过这里；本分组只承载上传，而 Android 缺少二进制上行通道，
 * 所以选择与上传都返回空结果，界面靠 `capabilities.cloudUpload` 隐藏入口
 * @returns 云盘上传接口实现
 */
export const createCloudApi = (): CloudUploadApi => ({
  /** 无字节上行通道，选择文件没有后续意义，直接返回空列表 */
  pickSongs: () => Promise.resolve([]),
  /** 上传恒为失败，错误码见 `CLOUD_UPLOAD_UNSUPPORTED_CODE` */
  uploadSong: () => Promise.resolve(unsupportedResult()),
  /** 上传不会发生，退订函数仍可安全调用 */
  onUploadProgress: () => () => {},
});
