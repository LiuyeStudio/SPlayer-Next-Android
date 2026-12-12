/**
 * Android 听歌识曲会话
 *
 * 两路音源：麦克风走渲染进程的 getUserMedia，桌面音频走原生 AudioPlaybackCapture；
 * 流程都是采集 8 秒 → 计算 AFP 指纹 → 网易云匹配 → 广播结果，
 * 语义与桌面 electron/main/services/recognition/session.ts 保持一致
 */

import type {
  RecognitionCandidate,
  RecognitionConfig,
  RecognitionErrorCode,
  RecognitionEvent,
} from "@shared/types/recognition";
import {
  captureMicrophone,
  type MicrophoneCaptureHandle,
} from "@/services/recognition/microphoneCapture";
import { computeFingerprint } from "./fingerprint";
import { matchFingerprint } from "./match";
import {
  isSystemCaptureSupported,
  startSystemCapture,
  type SystemCaptureHandle,
} from "./systemCapture";

/** 采集与指纹使用的采样率，与指纹库一致 */
const SAMPLE_RATE = 8000;

/** 静音判定阈值（8 kHz 单声道 RMS），与桌面一致 */
const SILENCE_RMS_THRESHOLD = 0.005;

/** 匹配窗口 3 秒、步长 1 秒，与桌面一致 */
const WINDOW_SAMPLES = 3 * SAMPLE_RATE;

/** 窗口滑动步长，单位为样本 */
const STEP_SAMPLES = 1 * SAMPLE_RATE;

/** 指纹输入的期望 RMS，与桌面一致 */
const TARGET_RMS = 0.1;

/** 增益上限，避免把近静音放大成噪声指纹，与桌面一致 */
const MAX_GAIN = 50;

/** 事件订阅者 */
const listeners = new Set<(event: RecognitionEvent) => void>();

/** 会话令牌：start / submitPcm / cancel 递增，异步步骤据此识别取消 */
let token = 0;

/** 当前采集句柄 */
let capture: MicrophoneCaptureHandle | null = null;

/** 当前桌面音频采集句柄 */
let systemCapture: SystemCaptureHandle | null = null;

/** 采集截止定时器 */
let timer: ReturnType<typeof setTimeout> | null = null;

/** 采集结束时唤醒 stop 的回调 */
let settleCapture: ((pcm: Float32Array) => void) | null = null;

/** 采集取消信号，abort 会释放媒体流 */
let abort: AbortController | null = null;

/**
 * 推送识别事件
 * @param event - 阶段、音量、候选或错误
 */
const emit = (event: RecognitionEvent): void => {
  for (const listener of listeners) {
    listener(event);
  }
};

/**
 * 释放采集资源
 */
const releaseCapture = (): void => {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  settleCapture = null;
  abort?.abort();
  abort = null;
  capture?.close();
  capture = null;
  systemCapture?.close();
  systemCapture = null;
};

/**
 * 以错误事件结束一次识别
 * @param current - 发起时的会话令牌
 * @param code - 共享错误码
 * @param message - 诊断信息
 */
const fail = (current: number, code: RecognitionErrorCode, message: string): void => {
  if (current !== token) return;
  releaseCapture();
  emit({ phase: "error", error: { code, message } });
};

/**
 * 8 kHz 单声道样本的 RMS
 * @param pcm - 待计算样本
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
 * 音量归一化：麦克风信号偏弱时放大到目标 RMS，过强时保持原样
 * @param pcm - 8 kHz 单声道样本
 * @returns 归一化后的样本
 */
const normalizeLevel = (pcm: Float32Array): Float32Array => {
  const current = rmsOf(pcm);
  if (current <= 0) return pcm;
  const gain = Math.min(MAX_GAIN, TARGET_RMS / current);
  if (gain <= 1) return pcm;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = pcm[i] * gain;
  }
  return out;
};

/**
 * 把采集异常映射成共享错误码
 * @param error - getUserMedia 或 AudioWorklet 抛出的异常
 * @returns 共享错误码
 */
const mapCaptureError = (error: unknown): RecognitionErrorCode => {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return "permission-denied";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "no-device";
    }
  }
  return "capture-failed";
};

/**
 * 采集指定时长后停止并返回样本
 * @param durationMs - 采集时长
 * @returns 8 kHz 单声道样本，取消时为空数组
 */
const collectSamples = (durationMs: number): Promise<Float32Array> =>
  new Promise<Float32Array>((resolve) => {
    settleCapture = resolve;
    timer = setTimeout(() => {
      timer = null;
      const handle = capture;
      settleCapture = null;
      capture = null;
      if (!handle) {
        resolve(new Float32Array(0));
        return;
      }
      void handle
        .stop()
        .catch(() => new Float32Array(0))
        .then((pcm) => {
          handle.close();
          resolve(pcm);
        });
    }, durationMs);
  });

/**
 * 识别一段 8 kHz 单声道样本：按 3 秒窗口 / 1 秒步长滑动，首个有候选的窗口即停止
 * @param raw - 待识别样本
 * @param current - 发起时的会话令牌
 */
const recognizePcm = async (raw: Float32Array, current: number): Promise<void> => {
  if (raw.length === 0) {
    fail(current, "capture-failed", "没有采集到音频数据");
    return;
  }
  const samples = normalizeLevel(raw);
  if (rmsOf(samples) < SILENCE_RMS_THRESHOLD) {
    fail(current, "silent-input", "没有采集到声音，请检查麦克风");
    return;
  }
  const windows: Array<{ start: number; pcm: Float32Array }> = [];
  for (let start = 0; start + WINDOW_SAMPLES <= samples.length; start += STEP_SAMPLES) {
    windows.push({ start, pcm: samples.slice(start, start + WINDOW_SAMPLES) });
  }
  if (windows.length === 0) {
    windows.push({ start: 0, pcm: samples });
  }
  emit({ phase: "fingerprinting" });
  for (const window of windows) {
    if (current !== token) return;
    const outcome = await computeFingerprint(window.pcm);
    if (current !== token) return;
    if (!outcome.fingerprint) {
      const unavailable = outcome.error?.startsWith("afp-unavailable") ?? false;
      fail(current, unavailable ? "afp-unavailable" : "unknown", outcome.error ?? "指纹生成失败");
      return;
    }
    emit({ phase: "matching" });
    const match = await matchFingerprint(outcome.fingerprint, WINDOW_SAMPLES / SAMPLE_RATE);
    if (current !== token) return;
    if (match.error) {
      fail(current, "network", "音频匹配服务不可用");
      return;
    }
    if (match.candidates.length === 0) continue;
    const candidates: RecognitionCandidate[] = match.candidates.map((candidate) => ({
      ...candidate,
      startTime: (candidate.startTime ?? 0) + window.start / SAMPLE_RATE,
    }));
    releaseCapture();
    emit({ phase: "done", candidates });
    return;
  }
  releaseCapture();
  emit({ phase: "done", candidates: [] });
};

/**
 * 走桌面音频采集的一次识别
 * @param config - 采集配置，source 为 system
 * @param current - 发起时的会话令牌
 */
const startSystem = async (config: RecognitionConfig, current: number): Promise<void> => {
  emit({ phase: "capturing", level: 0 });
  let interrupted = false;
  let handle: SystemCaptureHandle | null = null;
  const controller = new AbortController();
  abort = controller;
  try {
    handle = await startSystemCapture(
      (level) => {
        if (current === token) emit({ phase: "capturing", level });
      },
      (code, message) => {
        interrupted = true;
        if (current === token) fail(current, code, message);
      },
      config.durationMs,
      controller.signal,
    );
  } catch (error) {
    const code = (error as { code?: RecognitionErrorCode } | null)?.code ?? "capture-failed";
    fail(current, code, String((error as Error | null)?.message ?? error));
    return;
  }
  if (!handle) return;
  systemCapture = handle;
  if (current !== token) {
    releaseCapture();
    return;
  }
  const pcm = await handle.finished;
  if (interrupted || current !== token) return;
  await recognizePcm(pcm, current);
};

/**
 * 开始一次识别
 * @param config - 采集来源与时长
 */
export const startRecognition = async (config: RecognitionConfig): Promise<void> => {
  await cancelRecognition();
  const current = ++token;
  if (config.source === "system") {
    await startSystem(config, current);
    return;
  }
  emit({ phase: "capturing", level: 0 });
  abort = new AbortController();
  try {
    capture = await captureMicrophone(
      (level) => {
        if (current === token) emit({ phase: "capturing", level });
      },
      abort.signal,
      config.deviceId,
    );
  } catch (error) {
    fail(current, mapCaptureError(error), String(error));
    return;
  }
  if (current !== token) {
    releaseCapture();
    return;
  }
  const pcm = await collectSamples(config.durationMs);
  if (current !== token) return;
  await recognizePcm(pcm, current);
};

/**
 * 渲染进程提交样本时的识别入口，保持与桌面一致的 API 语义
 * @param pcm - 8 kHz 单声道样本
 */
export const submitPcm = async (pcm: Float32Array): Promise<void> => {
  await cancelRecognition();
  const current = ++token;
  emit({ phase: "capturing", level: 0 });
  await recognizePcm(pcm, current);
};

/**
 * 取消当前识别
 */
export const cancelRecognition = async (): Promise<void> => {
  token += 1;
  const settle = settleCapture;
  settleCapture = null;
  if (settle) settle(new Float32Array(0));
  releaseCapture();
};

/**
 * 当前环境是否具备识别所需的采集能力，麦克风与桌面音频任一可用即可
 * @returns 可用时为真
 */
export const isRecognitionSupported = async (): Promise<boolean> => {
  if (typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia) return true;
  return isSystemCaptureSupported();
};

/**
 * 订阅识别事件
 * @param listener - 事件回调
 * @returns 退订函数
 */
const onEvent = (listener: (event: RecognitionEvent) => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * 创建听歌识曲 API
 * @returns 与桌面同形状的识别能力实现
 */
export const createRecognitionApi = (): Window["api"]["recognition"] => ({
  isSupported: isRecognitionSupported,
  start: startRecognition,
  cancel: cancelRecognition,
  submitPcm,
  onEvent,
});
