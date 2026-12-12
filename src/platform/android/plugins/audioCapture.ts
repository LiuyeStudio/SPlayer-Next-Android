import { registerNativePlugin, subscribeNativeEvent } from "../native";

/** 采集数据块，与原生 SplayerAudioCaptureService 的分块格式一一对应 */
export interface NativeAudioCapturePcm {
  /** 小端 float32 样本的 base64 */
  data: string;
  /** 本块样本数 */
  samples: number;
  /** 采样率，固定 8000 */
  sampleRate: number;
}

/** 采集状态 */
export interface NativeAudioCaptureState {
  /** capturing 开始采集，stopped 正常收尾，error 失败退出 */
  state: "capturing" | "stopped" | "error";
  /** 错误码，取值 unsupported / permission-denied / capture-failed，仅 error 时给出 */
  code?: string;
  /** 诊断信息，仅 error 时给出 */
  message?: string;
}

/** 桌面音频采集插件接口 */
export interface SplayerAudioCapturePlugin {
  /** 查询系统是否支持播放声音采集 */
  isSupported: () => Promise<{ supported: boolean }>;
  /** 取录音权限与录屏授权后开始采集 */
  startCapture: () => Promise<{ ok: boolean }>;
  /** 停止采集 */
  stopCapture: () => Promise<void>;
}

/** 桌面音频采集插件代理 */
export const audioCapturePlugin =
  registerNativePlugin<SplayerAudioCapturePlugin>("SplayerAudioCapture");

/**
 * 订阅采集数据块
 * @param handler - 数据块回调
 * @returns 退订函数
 */
export const onAudioCapturePcm = (
  handler: (payload: NativeAudioCapturePcm) => void,
): (() => void) =>
  subscribeNativeEvent<NativeAudioCapturePcm>(
    audioCapturePlugin as unknown as { addListener: never },
    "pcm",
    handler,
  );

/**
 * 订阅采集状态
 * @param handler - 状态回调
 * @returns 退订函数
 */
export const onAudioCaptureState = (
  handler: (payload: NativeAudioCaptureState) => void,
): (() => void) =>
  subscribeNativeEvent<NativeAudioCaptureState>(
    audioCapturePlugin as unknown as { addListener: never },
    "state",
    handler,
  );
