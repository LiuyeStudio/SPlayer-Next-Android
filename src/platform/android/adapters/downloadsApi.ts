import type {
  DownloadApi,
  DownloadFolderScheme,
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
import { getConfigValue, setConfigValue } from "../core/settings-store";
import {
  copyFileToStorage,
  DEFAULT_DOWNLOAD_ROOT,
  ensureStorageAccess,
  isMediaStoreRoot,
  isTreeUri,
  pickStorageDirectory,
  removeStorageEntry,
  resolveStorageEntry,
  writeStorageText,
} from "../core/storage-dir";
import { httpPlugin } from "../plugins/http";
import { storePlugin } from "../plugins/store";
import { dataFilePath, readDataJson, renderablePath, writeDataJson } from "./dataStore";
import { writeDownloadTags } from "./downloadTags";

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

/** 外部目录条目的固定前缀，与普通应用私有路径区分开 */
const STORAGE_PATH_PREFIX = "tree:";

/** 外部目录条目在任务记录里的分隔符，树 uri 与 MediaStore 根都不含该字符 */
const STORAGE_PATH_SEPARATOR = "|";

/** 任务记录里的外部目录条目 */
export interface StoragePath {
  /** 目录根，SAF 树或 MediaStore 根 */
  dir: string;
  /** 目录内的相对路径，以 / 分隔 */
  relativePath: string;
}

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

/**
 * 判断目录是否需要经原生存储插件读写
 * @param dir - 目录值，可能是 SAF 树或 MediaStore 根
 * @returns 是否为外部目录
 */
const isExternalDir = (dir: string): boolean => isTreeUri(dir) || isMediaStoreRoot(dir);

/**
 * 把外部目录内的条目编码成任务记录里的路径
 * @param dir - 目录根，SAF 树或 MediaStore 根
 * @param relativePath - 目录内的相对路径，以 / 分隔
 * @returns 形如 `tree:content://…|歌手/歌名.mp3` 的编码路径
 */
export const encodeStoragePath = (dir: string, relativePath: string): string =>
  `${STORAGE_PATH_PREFIX}${dir}${STORAGE_PATH_SEPARATOR}${relativePath}`;

/**
 * 解析任务记录里的路径
 *
 * 只有带 `tree:` 前缀且目录确为外部根时才按条目解析，普通应用私有绝对路径返回 null
 * @param path - 任务记录里的路径
 * @returns 拆出的目录根与相对路径，普通路径为 null
 */
export const decodeStoragePath = (path: string): StoragePath | null => {
  if (!path.startsWith(STORAGE_PATH_PREFIX)) return null;
  const body = path.slice(STORAGE_PATH_PREFIX.length);
  const index = body.indexOf(STORAGE_PATH_SEPARATOR);
  if (index <= 0) return null;
  const dir = body.slice(0, index);
  if (!isExternalDir(dir)) return null;
  return { dir, relativePath: body.slice(index + 1) };
};

/**
 * 取配置的下载目录
 * @returns 配置值，未配置时为 null
 */
const configuredDownloadDir = (): string | null => {
  const configured = getConfigValue("download.dir");
  return typeof configured === "string" && configured.length > 0 ? configured : null;
};

/**
 * 取当前下载目录
 * @returns 配置的目录，未配置时为系统公共音乐目录
 */
const currentDownloadDir = (): string => configuredDownloadDir() ?? DEFAULT_DOWNLOAD_ROOT;

/**
 * 取下载的文件智能分类
 * @returns 分类方案，非法值按不分文件夹处理
 */
const folderScheme = (): DownloadFolderScheme => {
  const value = getConfigValue("system.download.folderScheme");
  return value === "artist" || value === "artist-album" ? value : "none";
};

/**
 * 判断记录里的文件是否还在
 * @param path - 任务记录里的路径
 * @returns 是否存在
 */
const fileExists = async (path: string): Promise<boolean> => {
  const storage = decodeStoragePath(path);
  if (storage) {
    const entry = await resolveStorageEntry(storage.dir, storage.relativePath);
    return entry !== null;
  }
  try {
    const { exists } = await storePlugin.exists({ path });
    return exists;
  } catch {
    return false;
  }
};

/**
 * 删除记录里的文件，失败忽略
 * @param path - 任务记录里的路径
 */
const removeFile = async (path: string): Promise<void> => {
  const storage = decodeStoragePath(path);
  try {
    if (storage) await removeStorageEntry(storage.dir, storage.relativePath);
    else await storePlugin.remove({ path });
  } catch (error) {
    console.warn("[download] 删除文件失败", error);
  }
};

/**
 * 取已落盘文件的可播放地址
 *
 * 外部目录条目必须返回原始 content 地址：播放器与 SAF 读取都只认原生 uri，
 * 一旦包装成 WebView 的 `_capacitor_content_` 地址，原生还原时会丢掉 authority 导致打不开
 * @param path - 任务记录里的路径
 * @returns 可播放地址，文件缺失时为 null
 */
const fileUrl = async (path: string): Promise<string | null> => {
  const storage = decodeStoragePath(path);
  if (!storage) return (await fileExists(path)) ? renderablePath(path) : null;
  try {
    const entry = await resolveStorageEntry(storage.dir, storage.relativePath);
    return entry?.uri ?? null;
  } catch (error) {
    // 目录授权被撤销时原生会直接报错，保留日志方便定位，不能静默当成文件不存在
    console.warn("[download] 解析外部目录文件失败", path, error);
    return null;
  }
};

/**
 * 把任务记录里的路径换成可直接播放的地址
 *
 * 记录里的路径可能是 `tree:` 编码的外部目录条目，渲染层不能直接当文件路径用
 * @param path - 任务记录里的路径
 * @returns 可播放地址，文件缺失时为 null
 */
export const resolveDownloadPath = (path: string): Promise<string | null> => fileUrl(path);

/**
 * 取已落盘文件在系统应用里可打开的地址
 *
 * 外部目录条目没有本地文件路径，只有 content 地址；应用私有文件仍是真实路径
 * @param path - 任务记录里的路径
 * @returns 打开地址，文件缺失时为 null
 */
export const resolveDownloadTarget = async (path: string): Promise<string | null> => {
  const storage = decodeStoragePath(path);
  if (!storage) return (await fileExists(path)) ? path : null;
  try {
    const entry = await resolveStorageEntry(storage.dir, storage.relativePath);
    return entry?.uri ?? null;
  } catch (error) {
    console.warn("[download] 解析外部目录条目失败", path, error);
    return null;
  }
};

/**
 * 把已完成任务映射成可播本地音轨，播放落盘文件而不是重新联网
 * @param task - 已完成任务
 * @returns 可播音轨，音频文件已失效时为 null
 */
export const downloadTaskTrack = async (task: DownloadTask): Promise<Track | null> => {
  if (!task.filePath) return null;
  const path = await fileUrl(task.filePath);
  if (!path) {
    console.warn("[download] 已完成任务的音频文件已失效", task.taskId, task.filePath);
    return null;
  }
  return { ...task.track, source: "local", path, id: task.filePath };
};

/** 下载播放队列：可播音轨与一一对应的已完成任务 */
export interface DownloadQueue {
  /** 可播本地音轨 */
  tracks: Track[];
  /** 与音轨一一对应的已完成任务 */
  tasks: DownloadTask[];
}

/**
 * 把已完成任务批量映射成播放队列，跳过音频文件已失效的条目
 * @param tasks - 已完成任务
 * @returns 可播队列，任务顺序与传入顺序一致
 */
export const buildDownloadQueue = async (tasks: DownloadTask[]): Promise<DownloadQueue> => {
  const resolved = await Promise.all(
    tasks.map(async (task) => ({ task, track: await downloadTaskTrack(task) })),
  );
  const queue: DownloadQueue = { tracks: [], tasks: [] };
  for (const item of resolved) {
    if (!item.track) continue;
    queue.tracks.push(item.track);
    queue.tasks.push(item.task);
  }
  return queue;
};

/**
 * 清洗下载路径里的单个片段
 * @param name - 原始片段
 * @returns 不含路径分隔符的片段，空串表示该段应被丢弃
 */
const sanitizeSegment = (name: string): string => {
  /** 控制字符用码点构造，避免在正则字面量里写转义序列 */
  const controlChars = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}]`, "g");
  return name
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(controlChars, "_")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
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
  return sanitizeSegment(raw) || track.id;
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
 * 拼出目标目录下的相对路径
 *
 * 智能分类生效时把歌手、专辑拼成子目录，文件名本身不再拆分
 * @param req - 下载请求
 * @returns 形如 `歌手/专辑/歌手 - 歌名.mp3` 的相对路径
 */
const downloadRelativePath = (req: DownloadRequest): string => {
  const scheme = folderScheme();
  if (scheme === "none") return downloadFileName(req);
  const artist = req.track.artists.map((item) => item.name).join(", ");
  const album = req.track.album?.name ?? "";
  const segments = (scheme === "artist" ? [artist] : [artist, album])
    .map(sanitizeSegment)
    .filter(Boolean);
  return [...segments, downloadFileName(req)].join("/");
};

/**
 * 把文件名换成同名歌词文件
 * @param path - 音频文件路径
 * @returns 同一位置下的 .lrc 路径
 */
const lyricPath = (path: string): string => path.replace(/\.[^./]+$/, ".lrc");

/**
 * 在同目录写出同名歌词文件
 * @param audioPath - 任务记录里的音频路径
 * @param lyrics - 歌词文本
 */
const writeLyricFile = async (audioPath: string, lyrics: string): Promise<void> => {
  const storage = decodeStoragePath(audioPath);
  try {
    if (storage) {
      await writeStorageText(storage.dir, lyricPath(storage.relativePath), lyrics);
      return;
    }
    await storePlugin.writeText({ path: lyricPath(audioPath), text: lyrics });
  } catch (error) {
    console.warn("[download] 歌词写入失败", error);
  }
};

/**
 * 把临时文件落到目标目录
 *
 * 原生 HTTP 插件只会写应用私有目录，SAF 树与 MediaStore 根必须先复制再删掉临时文件
 * @param dir - 目标目录
 * @param relativePath - 目标目录内的相对路径
 * @param stagedPath - 临时文件路径
 * @returns 任务记录里保存的路径
 */
const commitDownload = async (
  dir: string,
  relativePath: string,
  stagedPath: string,
): Promise<string> => {
  if (!isExternalDir(dir)) return stagedPath;
  await copyFileToStorage(dir, relativePath, stagedPath);
  await removeFile(stagedPath);
  return encodeStoragePath(dir, relativePath);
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
  const dir = currentDownloadDir();
  let errorCode: ErrorCode = ErrorCode.NETWORK_ERROR;
  try {
    // 旧系统写公共音乐目录要先拿到存储权限，拿不到时给出可读的失败原因
    if (isMediaStoreRoot(dir) && !(await ensureStorageAccess())) {
      errorCode = ErrorCode.PERMISSION_DENIED;
      throw new Error("DOWNLOAD_NO_STORAGE_ACCESS");
    }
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
    // 标签就地写进临时文件，随后的目录提交只会复制已带标签的文件，不必回读音频
    const tagsWritten = await writeDownloadTags(response.savedPath, req);
    const filePath = await commitDownload(dir, downloadRelativePath(req), response.savedPath);
    if (req.tagOptions.writeLrc && req.lyricText) {
      await writeLyricFile(filePath, req.lyricText);
    }
    const finished: DownloadTask = {
      ...downloading,
      status: "done",
      received: downloading.total,
      filePath,
      tagWarning: tagsWritten ? undefined : true,
      finishedAt: Date.now(),
    };
    replaceTask(finished);
    emitProgress({ taskId: req.taskId, received: finished.received, total: finished.total });
    await persist();
  } catch (error) {
    const failed: DownloadTask = {
      ...downloading,
      status: canceled.has(req.taskId) ? "canceled" : "failed",
      errorCode: canceled.has(req.taskId) ? undefined : errorCode,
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
      const url = await fileUrl(task.filePath);
      if (url) return url;
    }
    return null;
  },
  pickDir: async (): Promise<{ ok: boolean; dir: string; reason?: "canceled" }> => {
    const current = currentDownloadDir();
    const picked = await pickStorageDirectory();
    if (picked.canceled || !picked.dir) return { ok: false, dir: current, reason: "canceled" };
    setConfigValue("download.dir", picked.dir);
    return { ok: true, dir: picked.dir };
  },
  getDir: async (): Promise<string> => currentDownloadDir(),
  resetDir: async (): Promise<string> => {
    setConfigValue("download.dir", null);
    return currentDownloadDir();
  },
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
