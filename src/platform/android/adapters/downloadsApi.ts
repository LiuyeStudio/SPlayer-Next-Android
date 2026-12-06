import type {
  DownloadApi,
  DownloadProgress,
  DownloadRequest,
  DownloadResolvePayload,
  DownloadResolution,
  DownloadTask,
  DownloadTrackIdentity,
  EnqueueResult,
} from "@shared/types/download";
import type { Track } from "@shared/types/player";
import { ErrorCode } from "@shared/types/errors";
import { httpPlugin } from "../plugins/http";
import { storePlugin } from "../plugins/store";
import {
  dataFilePath,
  downloadsDirectory,
  readDataJson,
  renderablePath,
  writeDataJson,
} from "./dataStore";

/** 下载记录文件结构，落盘为 downloads.json */
interface DownloadFile {
  /** 结构版本 */
  version: number;
  /** 历史任务 */
  tasks: DownloadTask[];
}

/** 下载记录文件版本 */
const FILE_VERSION = 1;

/** 文件名最大长度，避免超出文件系统限制 */
const MAX_NAME_LENGTH = 120;

let tasks: DownloadTask[] | null = null;
let loading: Promise<void> | null = null;
let pumping = false;

const pending: DownloadRequest[] = [];
const awaitingResolution = new Map<string, DownloadRequest>();
const canceled = new Set<string>();
const progressListeners = new Set<(data: DownloadProgress) => void>();
const stateListeners = new Set<(task: DownloadTask) => void>();
const resolveListeners = new Set<(payload: DownloadResolvePayload) => void>();

/** 判断落盘条目是否可用 */
const isDownloadTask = (value: unknown): value is DownloadTask => {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<DownloadTask>;
  return typeof record.taskId === "string" && typeof record.status === "string" && !!record.track;
};

/** 广播任务状态 */
const emitState = (task: DownloadTask): void => {
  for (const listener of stateListeners) listener(task);
};

/** 广播任务进度 */
const emitProgress = (data: DownloadProgress): void => {
  for (const listener of progressListeners) listener(data);
};

/** 任务去重键，流媒体额外区分服务器版本 */
const taskKey = (task: DownloadTask): string =>
  `${task.track.source}:${task.track.id}:${task.qualityLevel}:${task.track.serverRevision ?? 0}`;

/** 曲目身份键，用于查询已下载文件 */
const identityKey = (track: DownloadTrackIdentity): string =>
  `${track.source}:${track.id}:${track.serverRevision ?? 0}`;

/** 按 taskId 查找任务 */
const findTask = (taskId: string): DownloadTask | undefined =>
  (tasks ?? []).find((task) => task.taskId === taskId);

/** 用新状态替换任务并广播 */
const replaceTask = (task: DownloadTask): void => {
  tasks = (tasks ?? []).map((item) => (item.taskId === task.taskId ? task : item));
  emitState(task);
};

/** 写出下载记录 */
const persist = async (): Promise<void> => {
  try {
    const payload: DownloadFile = { version: FILE_VERSION, tasks: tasks ?? [] };
    await writeDataJson(await dataFilePath("downloads.json"), payload);
  } catch (error) {
    console.warn("[download] 记录保存失败", error);
  }
};

/** 从磁盘加载下载记录，未完成任务标记为已中断 */
const loadTasks = async (): Promise<void> => {
  const file = await readDataJson<DownloadFile>(await dataFilePath("downloads.json"));
  const rows = file && Array.isArray(file.tasks) ? file.tasks.filter(isDownloadTask) : [];
  let changed = false;
  tasks = rows.map((task) => {
    if (task.status !== "queued" && task.status !== "downloading") return task;
    changed = true;
    return { ...task, status: "interrupted" };
  });
  if (changed) await persist();
};

/**
 * 保证下载记录已加载
 * @returns 任务列表
 */
const ensureTasks = async (): Promise<DownloadTask[]> => {
  if (tasks) return tasks;
  if (!loading) {
    loading = loadTasks().finally(() => {
      loading = null;
    });
  }
  await loading;
  return tasks ?? [];
};

/** 判断文件是否存在 */
const fileExists = async (path: string): Promise<boolean> => {
  try {
    const { exists } = await storePlugin.exists({ path });
    return exists;
  } catch {
    return false;
  }
};

/** 删除文件，失败忽略 */
const removeFile = async (path: string): Promise<void> => {
  try {
    await storePlugin.remove({ path });
  } catch (error) {
    console.warn("[download] 删除文件失败", error);
  }
};

/**
 * 生成安全的下载文件名
 * @param track - 目标曲目
 * @returns 不含路径分隔符的文件名
 */
const safeFileName = (track: Track): string => {
  const artist = track.artists
    .map((item) => item.name)
    .filter(Boolean)
    .join(", ");
  const raw = artist ? `${artist} - ${track.title}` : track.title;
  /** 控制字符用码点构造，避免在正则字面量里写转义序列 */
  const controlChars = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}]`, "g");
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(controlChars, "_")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return cleaned || track.id;
};

/** 从 URL 推断扩展名 */
const extensionOf = (url: string): string | undefined => {
  const match = /\.([a-z0-9]{2,5})(?:$|\?)/i.exec(url.split("/").pop() ?? "");
  return match ? match[1].toLowerCase() : undefined;
};

/**
 * 拼出下载文件名，声明格式优先
 * @param req - 下载请求
 * @returns 带扩展名的文件名
 */
const downloadFileName = (req: DownloadRequest): string => {
  const format = req.declaredFormat || extensionOf(req.url ?? "") || "mp3";
  return `${safeFileName(req.track)}.${format}`;
};

/**
 * 在同目录写出同名歌词文件
 * @param audioPath - 音频文件路径
 * @param lyrics - 歌词文本
 */
const writeLyricFile = async (audioPath: string, lyrics: string): Promise<void> => {
  const lrcPath = audioPath.replace(/\.[^./]+$/, ".lrc");
  try {
    await storePlugin.writeText({ path: lrcPath, text: lyrics });
  } catch (error) {
    console.warn("[download] 歌词写入失败", error);
  }
};

/**
 * 构造解析请求载荷
 * @param req - 下载请求
 * @returns 下发给渲染层的载荷
 */
const toResolvePayload = (req: DownloadRequest): DownloadResolvePayload => ({
  taskId: req.taskId,
  track: req.track,
  qualityLevel: req.qualityLevel,
  tagOptions: req.tagOptions,
  coverUrl: req.coverUrl,
  usePlaybackForDownload: req.usePlaybackForDownload,
  lyricFileFormat: req.lyricFileFormat,
});

/**
 * 执行单个下载任务
 * @param req - 下载请求
 * @param record - 对应任务记录
 */
const runRequest = async (req: DownloadRequest, record: DownloadTask): Promise<void> => {
  if (!req.url) {
    // 缺少直链时交由渲染层解析，任务留在队列里等回传
    awaitingResolution.set(req.taskId, req);
    for (const listener of resolveListeners) listener(toResolvePayload(req));
    return;
  }
  const downloading: DownloadTask = { ...record, status: "downloading" };
  replaceTask(downloading);
  emitProgress({ taskId: req.taskId, received: 0, total: downloading.total });
  try {
    const response = await httpPlugin.request({
      url: req.url,
      saveTo: { filename: downloadFileName(req) },
    });
    if (canceled.has(req.taskId)) {
      canceled.delete(req.taskId);
      if (response.savedPath) await removeFile(response.savedPath);
      return;
    }
    if (!response.savedPath) throw new Error("DOWNLOAD_SAVE_FAILED");
    if (req.tagOptions.writeLrc && req.lyricText) {
      await writeLyricFile(response.savedPath, req.lyricText);
    }
    const finished: DownloadTask = {
      ...downloading,
      status: "done",
      received: downloading.total,
      filePath: response.savedPath,
      finishedAt: Date.now(),
    };
    replaceTask(finished);
    emitProgress({ taskId: req.taskId, received: finished.received, total: finished.total });
    await persist();
  } catch (error) {
    const failed: DownloadTask = {
      ...downloading,
      status: canceled.has(req.taskId) ? "canceled" : "failed",
      errorCode: canceled.has(req.taskId) ? undefined : ErrorCode.NETWORK_ERROR,
      finishedAt: Date.now(),
    };
    canceled.delete(req.taskId);
    replaceTask(failed);
    console.warn("[download] 任务失败", req.taskId, error);
    await persist();
  }
};

/** 串行消费下载队列 */
const pump = async (): Promise<void> => {
  if (pumping) return;
  pumping = true;
  try {
    while (pending.length) {
      const req = pending.shift();
      if (!req) break;
      const record = findTask(req.taskId);
      if (!record || record.status !== "queued") continue;
      await runRequest(req, record);
    }
  } finally {
    pumping = false;
  }
};

/**
 * 入队一个下载任务
 * @param req - 下载请求
 * @returns 入队结果
 */
const enqueue = async (req: DownloadRequest): Promise<EnqueueResult> => {
  await ensureTasks();
  const key = `${req.track.source}:${req.track.id}:${req.qualityLevel}:${req.track.serverRevision ?? 0}`;
  const active = (tasks ?? []).find(
    (task) => (task.status === "queued" || task.status === "downloading") && taskKey(task) === key,
  );
  if (active) return { ok: false, reason: "queued" };
  const finished = (tasks ?? []).find((task) => task.status === "done" && taskKey(task) === key);
  if (finished?.filePath && (await fileExists(finished.filePath))) {
    return { ok: false, reason: "downloaded" };
  }
  const record: DownloadTask = {
    taskId: req.taskId,
    status: "queued",
    track: req.track,
    qualityLevel: req.qualityLevel,
    received: 0,
    total: req.declaredSize ?? 0,
    createdAt: Date.now(),
  };
  tasks = [...(tasks ?? []).filter((task) => task.taskId !== req.taskId), record];
  emitState(record);
  pending.push(req);
  await persist();
  void pump();
  return { ok: true };
};

/**
 * 创建 Android 下载 API
 * 单文件通过原生 HTTP 插件直接落盘，进度在开始与完成时各广播一次
 * @returns 下载 API 实现
 */
export const createDownloadApi = (): DownloadApi => ({
  start: (req: DownloadRequest) => enqueue(req),
  startMany: async (reqs: DownloadRequest[]): Promise<EnqueueResult[]> => {
    const results: EnqueueResult[] = [];
    for (const req of reqs) results.push(await enqueue(req));
    return results;
  },
  cancel: async (taskId: string): Promise<void> => {
    const task = findTask(taskId);
    if (!task) return;
    const index = pending.findIndex((req) => req.taskId === taskId);
    if (index >= 0) pending.splice(index, 1);
    awaitingResolution.delete(taskId);
    if (task.status === "downloading") canceled.add(taskId);
    const next: DownloadTask = { ...task, status: "canceled", finishedAt: Date.now() };
    replaceTask(next);
    await persist();
  },
  retry: async (req: DownloadRequest): Promise<EnqueueResult> => {
    await ensureTasks();
    const task = findTask(req.taskId);
    if (!task) return enqueue(req);
    canceled.delete(req.taskId);
    const reset: DownloadTask = {
      ...task,
      status: "queued",
      received: 0,
      total: req.declaredSize ?? task.total,
      errorCode: undefined,
      finishedAt: undefined,
    };
    replaceTask(reset);
    pending.push(req);
    await persist();
    void pump();
    return { ok: true };
  },
  remove: async (taskId: string): Promise<void> => {
    const task = findTask(taskId);
    if (!task) return;
    if (task.filePath) {
      await removeFile(task.filePath);
      await removeFile(task.filePath.replace(/\.[^./]+$/, ".lrc"));
    }
    tasks = (tasks ?? []).filter((item) => item.taskId !== taskId);
    await persist();
  },
  clearFinished: async (): Promise<void> => {
    await ensureTasks();
    tasks = (tasks ?? []).filter(
      (task) => task.status === "queued" || task.status === "downloading" || task.status === "done",
    );
    await persist();
  },
  list: async (): Promise<DownloadTask[]> => {
    await ensureTasks();
    return [...(tasks ?? [])].sort((left, right) => right.createdAt - left.createdAt);
  },
  lookup: async (track: DownloadTrackIdentity): Promise<string | null> => {
    if (track.source === "local") return null;
    await ensureTasks();
    const key = identityKey(track);
    for (const task of tasks ?? []) {
      if (task.status !== "done" || !task.filePath) continue;
      if (identityKey(task.track) !== key) continue;
      if (await fileExists(task.filePath)) return renderablePath(task.filePath);
    }
    return null;
  },
  pickDir: async (): Promise<{ ok: boolean; dir: string; reason?: "canceled" }> => ({
    ok: false,
    dir: await downloadsDirectory(),
    reason: "canceled",
  }),
  getDir: async (): Promise<string> => downloadsDirectory(),
  resetDir: async (): Promise<string> => downloadsDirectory(),
  submitResolution: async (taskId: string, res: DownloadResolution): Promise<void> => {
    const request = awaitingResolution.get(taskId);
    if (!request) return;
    awaitingResolution.delete(taskId);
    pending.push({
      ...request,
      url: res.url,
      declaredFormat: res.declaredFormat ?? request.declaredFormat,
      declaredSize: res.declaredSize ?? request.declaredSize,
      lyricText: res.lyricText ?? request.lyricText,
      ttmlText: res.ttmlText ?? request.ttmlText,
    });
    void pump();
  },
  failResolution: async (taskId: string): Promise<void> => {
    awaitingResolution.delete(taskId);
    const task = findTask(taskId);
    if (!task) return;
    const failed: DownloadTask = {
      ...task,
      status: "failed",
      errorCode: ErrorCode.NETWORK_ERROR,
      finishedAt: Date.now(),
    };
    replaceTask(failed);
    await persist();
  },
  onProgress: (callback: (data: DownloadProgress) => void): (() => void) => {
    progressListeners.add(callback);
    return (): void => {
      progressListeners.delete(callback);
    };
  },
  onState: (callback: (task: DownloadTask) => void): (() => void) => {
    stateListeners.add(callback);
    return (): void => {
      stateListeners.delete(callback);
    };
  },
  onResolve: (callback: (payload: DownloadResolvePayload) => void): (() => void) => {
    resolveListeners.add(callback);
    return (): void => {
      resolveListeners.delete(callback);
    };
  },
});
