/**
 * AFP 指纹计算入口
 *
 * 指纹在 Worker 中计算，避免解析 wasm 与特征提取阻塞界面
 */

/** 单次指纹计算的结果 */
export interface FingerprintOutcome {
  /** 指纹字符串，成功时才有 */
  fingerprint?: string;
  /** 失败原因，失败时才有 */
  error?: string;
}

/** worker 回包 */
interface FingerprintResponse {
  /** 任务序号 */
  id: number;
  /** 指纹字符串 */
  fingerprint?: string;
  /** 失败原因 */
  error?: string;
}

/** afp 资产在 dist 中的相对路径，与 public/afp 对应 */
const AFP_MODULE_PATH = "afp/afp.mjs";

let worker: Worker | null = null;

let sequence = 0;

/** 按序号等待中的任务 */
const pending = new Map<number, (outcome: FingerprintOutcome) => void>();

/**
 * 以失败结束所有等待中的任务
 * @param error - 回传给调用方的原因
 */
const failAll = (error: string): void => {
  for (const settle of pending.values()) {
    settle({ error });
  }
  pending.clear();
};

/**
 * 取指纹 worker，异常退出后下次调用会重建
 * @returns worker 实例
 */
const ensureWorker = (): Worker => {
  if (worker) return worker;
  const instance = new Worker(new URL("./fingerprint.worker.ts", import.meta.url), {
    type: "module",
  });
  instance.addEventListener("message", (event: MessageEvent<FingerprintResponse>) => {
    const settle = pending.get(event.data.id);
    if (!settle) return;
    pending.delete(event.data.id);
    settle({ fingerprint: event.data.fingerprint, error: event.data.error });
  });
  instance.addEventListener("error", (event) => {
    failAll(`afp-unavailable: worker 异常退出 ${event.message}`);
    instance.terminate();
    worker = null;
  });
  worker = instance;
  return instance;
};

/**
 * 计算一段 8 kHz 单声道样本的 AFP 指纹
 * @param pcm - 待计算样本
 * @returns 指纹字符串或失败原因
 */
export const computeFingerprint = (pcm: Float32Array): Promise<FingerprintOutcome> => {
  if (pcm.length === 0) {
    return Promise.resolve({ error: "afp-unavailable: 样本为空" });
  }
  const id = ++sequence;
  const instance = ensureWorker();
  const moduleUrl = new URL(AFP_MODULE_PATH, document.baseURI).href;
  return new Promise<FingerprintOutcome>((resolve) => {
    pending.set(id, resolve);
    instance.postMessage({ id, pcm, moduleUrl });
  });
};
