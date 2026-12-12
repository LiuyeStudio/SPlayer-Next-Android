import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadTask } from "@shared/types/download";
import type { StorageEntry } from "../plugins/storage";
import {
  buildDownloadQueue,
  decodeStoragePath,
  downloadTaskTrack,
  encodeStoragePath,
  resolveDownloadPath,
  resolveDownloadTarget,
} from "./downloadsApi";

/** 原生存储插件解析条目的返回值 */
const resolveStorageEntry = vi.fn(
  async (_dir: string, _relativePath: string): Promise<StorageEntry | null> => null,
);
/** 应用私有目录里文件是否存在 */
const storeExists = vi.fn(async (_args: { path: string }) => true);
/** 私有绝对路径转 WebView 地址 */
const renderablePath = vi.fn((path: string) => `https://localhost/_capacitor_file_${path}`);

vi.mock("../core/storage-dir", () => ({
  DEFAULT_DOWNLOAD_ROOT: "mediastore:Music",
  isTreeUri: (dir: string) => dir.startsWith("content://"),
  isMediaStoreRoot: (dir: string) => dir.startsWith("mediastore:"),
  ensureStorageAccess: async () => true,
  pickStorageDirectory: async () => ({ canceled: true }),
  resolveStorageEntry: (dir: string, relativePath: string) =>
    resolveStorageEntry(dir, relativePath),
  removeStorageEntry: async () => true,
  copyFileToStorage: async () => undefined,
  writeStorageText: async () => undefined,
}));

vi.mock("../plugins/store", () => ({
  storePlugin: {
    exists: async (args: { path: string }) => ({ exists: await storeExists(args) }),
    readText: async () => ({ text: "" }),
    writeText: async () => undefined,
    remove: async () => true,
  },
}));

vi.mock("../plugins/http", () => ({ httpPlugin: { request: vi.fn() } }));

vi.mock("../core/settings-store", () => ({
  getConfigValue: () => "mediastore:Music",
  setConfigValue: async () => undefined,
}));

vi.mock("./dataStore", () => ({
  dataFilePath: async (name: string) => `/data/user/0/com.splayer.next/files/${name}`,
  readDataJson: async () => null,
  writeDataJson: async () => undefined,
  renderablePath: (path: string) => renderablePath(path),
}));

/** 用户选中的 SAF 下载目录 */
const SAF_DIR = "content://com.android.externalstorage.documents/tree/primary%3AMusic";
/** SAF 目录内条目的原始 content 地址，文档 ID 保留 %3A 与 %2F 编码 */
const SAF_ENTRY_URI = `${SAF_DIR}/document/primary%3AMusic%2F周杰伦%2F七里香.mp3`;
/** 任务记录里的编码路径 */
const SAF_PATH = `tree:${SAF_DIR}|周杰伦/七里香.mp3`;
/** 改造前落在应用私有目录里的旧任务路径 */
const LEGACY_PATH = "/data/user/0/com.splayer.next/files/Music/周杰伦 - 七里香.mp3";

/**
 * 构造一条已完成任务
 * @param taskId - 任务标识
 * @param filePath - 任务记录里保存的路径
 * @returns 已完成任务
 */
const doneTask = (taskId: string, filePath: string): DownloadTask => ({
  taskId,
  status: "done",
  track: {
    id: `track-${taskId}`,
    source: "netease",
    title: "七里香",
    artists: [{ name: "周杰伦" }],
    duration: 299_000,
  },
  qualityLevel: "lossless",
  received: 1024,
  total: 1024,
  filePath,
  createdAt: 1,
  finishedAt: 2,
});

/**
 * 构造一条存储插件返回的条目
 * @param uri - 条目地址
 * @param relativePath - 相对存储根的路径
 * @returns 文件条目
 */
const entryOf = (uri: string, relativePath: string): StorageEntry => ({
  uri,
  name: relativePath.split("/").pop() ?? relativePath,
  relativePath,
  isDirectory: false,
  size: 1024,
  modifiedAt: 2,
});

beforeEach(() => {
  resolveStorageEntry.mockResolvedValue(null);
  storeExists.mockResolvedValue(true);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("编码路径往返", () => {
  it("SAF 树目录编码后再解码还原出目录与相对路径", () => {
    const encoded = encodeStoragePath(SAF_DIR, "周杰伦/七里香.mp3");

    expect(encoded).toBe(SAF_PATH);
    expect(decodeStoragePath(encoded)).toEqual({
      dir: SAF_DIR,
      relativePath: "周杰伦/七里香.mp3",
    });
  });

  it("MediaStore 伪根同样可往返，保留中文与空格", () => {
    const encoded = encodeStoragePath("mediastore:Music", "周杰伦 - 七里香.mp3");

    expect(decodeStoragePath(encoded)).toEqual({
      dir: "mediastore:Music",
      relativePath: "周杰伦 - 七里香.mp3",
    });
  });

  it("旧任务里的应用私有绝对路径不按编码路径解析", () => {
    expect(decodeStoragePath(LEGACY_PATH)).toBeNull();
  });

  it("前缀缺少分隔符或目录不是外部根时返回 null", () => {
    expect(decodeStoragePath("tree:content://tree/primary%3AMusic")).toBeNull();
    expect(decodeStoragePath("tree:file:///sdcard|a.mp3")).toBeNull();
  });
});

describe("已完成任务的播放地址", () => {
  it("外部目录条目直接返回原始 content 地址，不能包装成 WebView 地址", async () => {
    resolveStorageEntry.mockResolvedValue(entryOf(SAF_ENTRY_URI, "周杰伦/七里香.mp3"));

    const path = await resolveDownloadPath(SAF_PATH);

    expect(resolveStorageEntry).toHaveBeenCalledWith(SAF_DIR, "周杰伦/七里香.mp3");
    expect(path).toBe(SAF_ENTRY_URI);
    expect(path).not.toContain("_capacitor_content_");
  });

  it("外部目录条目已被删除时返回 null", async () => {
    resolveStorageEntry.mockResolvedValue(null);

    expect(await resolveDownloadPath(SAF_PATH)).toBeNull();
  });

  it("原生解析报错时返回 null 并留下日志而不是抛出", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    resolveStorageEntry.mockRejectedValue(new Error("no permission"));

    await expect(resolveDownloadPath(SAF_PATH)).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "[download] 解析外部目录文件失败",
      SAF_PATH,
      expect.any(Error),
    );
  });

  it("旧私有目录任务仍然可播，走 WebView 文件地址", async () => {
    storeExists.mockResolvedValue(true);

    expect(await resolveDownloadPath(LEGACY_PATH)).toBe(
      `https://localhost/_capacitor_file_${LEGACY_PATH}`,
    );
    expect(storeExists).toHaveBeenCalledWith({ path: LEGACY_PATH });
  });

  it("旧私有目录任务的文件已丢失时返回 null", async () => {
    storeExists.mockResolvedValue(false);

    expect(await resolveDownloadPath(LEGACY_PATH)).toBeNull();
  });
});

describe("已完成任务在系统应用里打开", () => {
  it("外部目录条目返回原始 content 地址", async () => {
    resolveStorageEntry.mockResolvedValue(entryOf(SAF_ENTRY_URI, "周杰伦/七里香.mp3"));

    expect(await resolveDownloadTarget(SAF_PATH)).toBe(SAF_ENTRY_URI);
  });

  it("私有目录条目返回真实文件路径", async () => {
    storeExists.mockResolvedValue(true);

    expect(await resolveDownloadTarget(LEGACY_PATH)).toBe(LEGACY_PATH);
  });
});

describe("下载队列", () => {
  it("把任务映射成本地音轨并复用任务记录里的曲目信息", async () => {
    resolveStorageEntry.mockResolvedValue(entryOf(SAF_ENTRY_URI, "周杰伦/七里香.mp3"));
    const task = doneTask("task-1", SAF_PATH);

    const track = await downloadTaskTrack(task);

    expect(track).toMatchObject({
      id: SAF_PATH,
      source: "local",
      path: SAF_ENTRY_URI,
      title: "七里香",
    });
  });

  it("音频文件失效的任务被跳过，其余任务顺序不变", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    resolveStorageEntry.mockImplementation(async (_dir: string, relativePath: string) =>
      relativePath === "周杰伦/七里香.mp3" ? entryOf(SAF_ENTRY_URI, relativePath) : null,
    );
    const queue = await buildDownloadQueue([
      doneTask("task-1", SAF_PATH),
      doneTask("task-2", `tree:${SAF_DIR}|周杰伦/已删除.mp3`),
    ]);

    expect(queue.tracks.map((track) => track.id)).toEqual([SAF_PATH]);
    expect(queue.tasks.map((task) => task.taskId)).toEqual(["task-1"]);
    expect(warn).toHaveBeenCalledWith(
      "[download] 已完成任务的音频文件已失效",
      "task-2",
      `tree:${SAF_DIR}|周杰伦/已删除.mp3`,
    );
  });

  it("没有可播条目时返回空队列", async () => {
    storeExists.mockResolvedValue(false);

    const queue = await buildDownloadQueue([doneTask("task-1", LEGACY_PATH)]);

    expect(queue).toEqual({ tracks: [], tasks: [] });
  });
});
