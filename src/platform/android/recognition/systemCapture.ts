/**
 * Android 桌面音频采集
 *
 * 采集跑在原生前台服务里（MediaProjection + AudioPlaybackCapture），原生按 100ms 一块
 * 下发 base64 的 float32 小端样本，这里解码并累积成 8 kHz 单声道 PCM
 */

import type { RecognitionErrorCode } from "@shared/types/recognition";
import {
  audioCapturePlugin,
  onAudioCapturePcm,
  onAudioCaptureState,
} from "../plugins/audioCapture";

/** 采集时长下限，太短拿不到可匹配的片段 */
const MIN_DURATION_MS = 1000;

/** 采集时长上限，与原生兜底上限一致 */
const MAX_DURATION_MS = 30_000;

/** 单个 float32 样本的字节数 */
const BYTES_PER_SAMPLE = 4;

/** 桌面音频采集句柄 */
export interface SystemCaptureHandle {
  /** 采集结束（到时或主动停止）后给出的样本，出错或取消时为空数组 */
  finished: Promise<Float32Array>;
  /** 提前停止采集，样本照常从 finished 取 */
  stop: () => void;
  /** 放弃采集，释放订阅并停掉原生采集 */
  close: () => void;
}

/**
 * 查询系统是否支持桌面音频采集
 * @returns 原生能力可用时为真
 */
export const isSystemCaptureSupported = async (): Promise<boolean> => {
  try {
    const result = await audioCapturePlugin.isSupported();
    return result?.supported === true;
  } catch {
    return false;
  }
};

/**
 * 把 base64 的小端 float32 字节流解码成样本
 * @param base64 - 原生下发的数据块
 * @param samples - 数据块样本数
 * @returns 8 kHz 单声道样本
 */
const decodeBlock = (base64: string, samples: number): Float32Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const pcm = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    pcm[i] = view.getFloat32(i * BYTES_PER_SAMPLE, true);
  }
  return pcm;
};

/**
 * 计算一块样本的 RMS
 * @param pcm - 8 kHz 单声道样本
 * @returns 均方根音量
 */
const rmsOf = (pcm: Float32Array): number => {
  let energy = 0;
  for (let i = 0; i < pcm.length; i++) {
    energy += pcm[i] * pcm[i];
  }
  return Math.sqrt(energy / Math.max(1, pcm.length));
};

/**
 * 把原生错误码映射成共享错误码
 * @param code - 原生给出的 code
 * @returns 共享错误码
 */
const mapNativeCode = (code?: string): RecognitionErrorCode => {
  if (code === "unsupported" || code === "permission-denied" || code === "capture-failed") {
    return code;
  }
  return "capture-failed";
};

/**
 * 请求录屏授权并开始采集桌面音频
 * @param onLevel - 每块样本到达时的音量回调（RMS）
 * @param onError - 采集开始后的错误回调；启动阶段的失败改由 reject 回报
 * @param durationMs - 采集时长，到时自动停止
 * @returns 采集句柄，系统真正进入采集后才 resolve
 */
export const startSystemCapture = (
  onLevel: (level: number) => void,
  onError: (code: RecognitionErrorCode, message: string) => void,
  durationMs: number,
  signal?: AbortSignal,
): Promise<SystemCaptureHandle> =>
  new Promise<SystemCaptureHandle>((resolve, reject) => {
    /** 已收到的样本块，取走即清空，不长期持有 */
    const chunks: Float32Array[] = [];
    /** 是否已收尾，收尾后到达的事件一律忽略 */
    let ended = false;
    /** 原生是否已进入采集 */
    let capturing = false;
    /** 到时自动停止的定时器 */
    let timer: ReturnType<typeof setTimeout> | null = null;
    let settleFinished: ((pcm: Float32Array) => void) | null = null;
    const finished = new Promise<Float32Array>((done) => {
      settleFinished = done;
    });
    let unsubscribePcm = (): void => {};
    let unsubscribeState = (): void => {};
    let removeAbort = (): void => {};

    /** 取出已收到的样本并清空缓冲 */
    const collect = (): Float32Array => {
      const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const merged = new Float32Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.length;
      }
      chunks.length = 0;
      return merged;
    };

    /** 收尾：解除订阅、停定时器、给出样本 */
    const finish = (pcm: Float32Array): void => {
      if (ended) return;
      ended = true;
      unsubscribePcm();
      unsubscribeState();
      removeAbort();
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      settleFinished?.(pcm);
      settleFinished = null;
    };

    /** 停掉原生采集，失败直接忽略：样本已经拿到手 */
    const stopNative = (): void => {
      void audioCapturePlugin.stopCapture().catch(() => undefined);
    };

    /** 出错收尾：已进入采集走 onError，尚未进入采集则让启动流程 reject */
    const failCapture = (code: RecognitionErrorCode, message: string): void => {
      if (ended) return;
      finish(new Float32Array(0));
      if (!capturing) {
        stopNative();
        reject(Object.assign(new Error(message), { code }));
        return;
      }
      onError(code, message);
    };

    const handle: SystemCaptureHandle = {
      finished,
      stop: () => {
        if (ended) return;
        finish(collect());
        stopNative();
      },
      close: () => {
        if (ended) return;
        finish(new Float32Array(0));
        stopNative();
      },
    };

    unsubscribePcm = onAudioCapturePcm((payload) => {
      if (ended || !capturing) return;
      const pcm = decodeBlock(payload.data, payload.samples);
      chunks.push(pcm);
      onLevel(rmsOf(pcm));
    });

    unsubscribeState = onAudioCaptureState((payload) => {
      if (ended) return;
      if (payload.state === "capturing") {
        capturing = true;
        // 到时自动停采，避免页面失联后前台服务与录屏一直被占着
        const duration = Math.min(Math.max(durationMs, MIN_DURATION_MS), MAX_DURATION_MS);
        timer = setTimeout(() => {
          timer = null;
          finish(collect());
          stopNative();
        }, duration);
        resolve(handle);
        return;
      }
      if (payload.state === "error") {
        failCapture(mapNativeCode(payload.code), payload.message ?? "桌面音频采集中断");
        return;
      }
      finish(collect());
    });

    /** 取消信号：授权途中被取消时立刻收尾，避免订阅与录屏授权悬空 */
    const onAbort = (): void => {
      failCapture("capture-failed", "桌面音频采集已取消");
    };
    removeAbort = () => signal?.removeEventListener("abort", onAbort);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });

    audioCapturePlugin.startCapture().catch((error: unknown) => {
      const code = mapNativeCode((error as { code?: string } | null)?.code);
      failCapture(code, String((error as Error | null)?.message ?? error));
    });
  });
