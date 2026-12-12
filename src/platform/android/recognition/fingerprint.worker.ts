/**
 * AFP 指纹 Worker
 *
 * afp.mjs 是纯 ESM（wasm 以 base64 内联在其依赖里），按主线程传入的地址动态加载。
 * 加载或计算失败时回传 afp-unavailable，避免静默产出空指纹
 */

/** 主线程下发的指纹任务 */
interface FingerprintRequest {
  /** 任务序号，用于匹配回包 */
  id: number;
  /** 8 kHz 单声道样本 */
  pcm: Float32Array;
  /** afp.mjs 的绝对地址 */
  moduleUrl: string;
}

/** 回传给主线程的结果 */
interface FingerprintResponse {
  /** 任务序号 */
  id: number;
  /** 指纹字符串，成功时才有 */
  fingerprint?: string;
  /** 失败原因，失败时才有 */
  error?: string;
}

/** afp.mjs 中本模块需要的最小导出形状 */
interface AfpModule {
  GenerateFP: (pcm: Float32Array) => Promise<string>;
}

/** worker 作用域中用到的方法 */
interface WorkerScope {
  postMessage: (message: FingerprintResponse) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<FingerprintRequest>) => void,
  ) => void;
}

const scope = self as unknown as WorkerScope;

/** 模块只加载一次；失败后保持 rejected，避免每段音频都重走一次加载 */
let modulePromise: Promise<AfpModule> | null = null;

/**
 * 按地址加载指纹模块
 * @param url - afp.mjs 的绝对地址
 * @returns 模块导出
 */
const loadModule = (url: string): Promise<AfpModule> => {
  modulePromise ??= import(/* @vite-ignore */ url).then((mod: AfpModule) => {
    if (typeof mod.GenerateFP !== "function") {
      throw new Error("afp.mjs 未导出 GenerateFP");
    }
    return mod;
  });
  return modulePromise;
};

scope.addEventListener("message", (event) => {
  const { id, pcm, moduleUrl } = event.data;
  void (async () => {
    try {
      const mod = await loadModule(moduleUrl);
      const fingerprint = await mod.GenerateFP(pcm);
      if (!fingerprint) {
        throw new Error("指纹为空");
      }
      scope.postMessage({ id, fingerprint });
    } catch (error) {
      scope.postMessage({ id, error: `afp-unavailable: ${String(error)}` });
    }
  })();
});
