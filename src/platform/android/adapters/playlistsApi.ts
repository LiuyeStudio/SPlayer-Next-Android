import type {
  LegacyPlaylistRecord,
  PlaylistApi,
  PlaylistCreateInput,
  PlaylistDetail,
  PlaylistSummary,
  PlaylistUpdateInput,
} from "@shared/types/playlist";
import { dataFilePath, readDataJson, writeDataJson } from "./dataStore";
import { ensureLoaded, fingerprint, hasTrack, tracksByIds } from "./libraryIndex";

/** 歌单文件结构，落盘为 playlists.json */
interface PlaylistFile {
  /** 结构版本 */
  version: number;
  /** 歌单列表 */
  items: StoredPlaylist[];
}

/** 落盘的单条歌单，曲目只存 id */
interface StoredPlaylist {
  id: string;
  title: string;
  description?: string;
  cover?: string;
  trackIds: string[];
  createTime: number;
  updateTime: number;
}

/** 歌单文件版本 */
const FILE_VERSION = 1;

/** 本地歌单 id 前缀 */
const ID_PREFIX = "pl_";

let items: StoredPlaylist[] | null = null;
let loading: Promise<void> | null = null;

/** 判断文件中的条目是否可用 */
const isStoredPlaylist = (value: unknown): value is StoredPlaylist => {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<StoredPlaylist>;
  return (
    typeof record.id === "string" &&
    typeof record.title === "string" &&
    Array.isArray(record.trackIds)
  );
};

/**
 * 生成歌单 id，优先使用 WebView 提供的 uuid
 * @returns 形如 pl_<uuid> 的 id
 */
const createId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `${ID_PREFIX}${crypto.randomUUID()}`
    : `${ID_PREFIX}${fingerprint(`${Date.now()}-${Math.random()}`)}`;

/** 把落盘结构转成列表项 */
const toSummary = (item: StoredPlaylist): PlaylistSummary => ({
  id: item.id,
  type: "local",
  title: item.title,
  description: item.description,
  cover: item.cover,
  trackCount: item.trackIds.length,
  createTime: item.createTime,
  updateTime: item.updateTime,
});

/**
 * 追加曲目时同步歌单封面，与桌面回填首个有封面的曲目一致
 * @param item - 歌单
 * @param incoming - 新加入的曲目 id
 */
const backfillCover = async (item: StoredPlaylist, incoming: string[]): Promise<void> => {
  if (item.cover || !incoming.length) return;
  const [first] = await tracksByIds(incoming);
  if (first?.cover) item.cover = first.cover;
};

/** 写出歌单文件 */
const persist = async (): Promise<void> => {
  const payload: PlaylistFile = { version: FILE_VERSION, items: items ?? [] };
  try {
    await writeDataJson(await dataFilePath("playlists.json"), payload);
  } catch (error) {
    console.warn("[playlist] 歌单保存失败", error);
  }
};

/** 裁掉已不在曲库中的曲目 id，避免计数虚高 */
const pruneUnavailable = async (): Promise<void> => {
  if (!items?.length) return;
  let dirty = false;
  for (const item of items) {
    const kept = item.trackIds.filter((trackId) => hasTrack(trackId));
    if (kept.length !== item.trackIds.length) {
      item.trackIds = kept;
      dirty = true;
    }
  }
  if (dirty) await persist();
};

/** 从磁盘加载歌单 */
const loadPlaylists = async (): Promise<void> => {
  const file = await readDataJson<PlaylistFile>(await dataFilePath("playlists.json"));
  items = file && Array.isArray(file.items) ? file.items.filter(isStoredPlaylist) : [];
  await ensureLoaded();
  await pruneUnavailable();
};

/**
 * 保证歌单已加载
 * @returns 歌单列表
 */
const ensurePlaylists = async (): Promise<StoredPlaylist[]> => {
  if (items) return items;
  if (!loading) {
    loading = loadPlaylists().finally(() => {
      loading = null;
    });
  }
  await loading;
  return items ?? [];
};

/** 按 id 查找歌单 */
const findPlaylist = (id: string): StoredPlaylist | undefined =>
  (items ?? []).find((item) => item.id === id);

/**
 * 创建歌单 API
 * 歌单以 JSON 形式存放在数据目录，曲目只保存 id，读取时按索引还原
 * @returns 歌单 API 实现
 */
export const createPlaylistApi = (): PlaylistApi => ({
  list: async () => {
    const all = await ensurePlaylists();
    return [...all]
      .sort((left, right) => right.createTime - left.createTime || left.id.localeCompare(right.id))
      .map(toSummary);
  },
  get: async (id: string): Promise<PlaylistDetail | null> => {
    await ensurePlaylists();
    const item = findPlaylist(id);
    if (!item) return null;
    const tracks = await tracksByIds(item.trackIds);
    return { ...toSummary(item), tracks };
  },
  create: async (input: PlaylistCreateInput): Promise<PlaylistSummary> => {
    await ensurePlaylists();
    const title = input.title.trim();
    if (!title) throw new Error("PLAYLIST_TITLE_REQUIRED");
    const now = Date.now();
    const item: StoredPlaylist = {
      id: createId(),
      title,
      description: input.description,
      trackIds: [],
      createTime: now,
      updateTime: now,
    };
    items = [...(items ?? []), item];
    await persist();
    return toSummary(item);
  },
  update: async (id: string, input: PlaylistUpdateInput): Promise<PlaylistSummary | null> => {
    await ensurePlaylists();
    const item = findPlaylist(id);
    if (!item) return null;
    if (input.title !== undefined) {
      const title = input.title.trim();
      if (!title) throw new Error("PLAYLIST_TITLE_REQUIRED");
      item.title = title;
    }
    if (input.description !== undefined) item.description = input.description || undefined;
    if (input.cover !== undefined) item.cover = input.cover || undefined;
    item.updateTime = Date.now();
    await persist();
    return toSummary(item);
  },
  remove: async (id: string): Promise<void> => {
    await ensurePlaylists();
    items = (items ?? []).filter((item) => item.id !== id);
    await persist();
  },
  addTracks: async (id: string, trackIds: string[]): Promise<number> => {
    await ensurePlaylists();
    const item = findPlaylist(id);
    if (!item) return 0;
    const known = new Set(item.trackIds);
    const incoming: string[] = [];
    for (const trackId of trackIds) {
      if (!known.has(trackId) && hasTrack(trackId)) {
        known.add(trackId);
        incoming.push(trackId);
      }
    }
    if (!incoming.length) return 0;
    // 新歌置于队首，对应桌面把现有 position 整体后移的做法
    item.trackIds = [...incoming, ...item.trackIds];
    await backfillCover(item, incoming);
    item.updateTime = Date.now();
    await persist();
    return incoming.length;
  },
  removeTracks: async (id: string, trackIds: string[]): Promise<number> => {
    await ensurePlaylists();
    const item = findPlaylist(id);
    if (!item) return 0;
    const dropped = new Set(trackIds);
    const before = item.trackIds.length;
    item.trackIds = item.trackIds.filter((trackId) => !dropped.has(trackId));
    const removed = before - item.trackIds.length;
    if (!removed) return 0;
    if (!item.trackIds.length) item.cover = undefined;
    item.updateTime = Date.now();
    await persist();
    return removed;
  },
  importLegacy: async (records: LegacyPlaylistRecord[]): Promise<void> => {
    await ensurePlaylists();
    const now = Date.now();
    for (const record of records) {
      if (!record?.id || !record.title?.trim()) continue;
      if (findPlaylist(record.id)) continue;
      const trackIds: string[] = [];
      for (const trackId of record.trackIds ?? []) {
        if (hasTrack(trackId) && !trackIds.includes(trackId)) trackIds.push(trackId);
      }
      items = [
        ...(items ?? []),
        {
          id: record.id,
          title: record.title.trim(),
          description: record.description,
          cover: record.cover,
          trackIds,
          createTime: record.createTime ?? now,
          updateTime: record.updateTime ?? now,
        },
      ];
    }
    await persist();
  },
  clear: async (): Promise<void> => {
    await ensurePlaylists();
    items = [];
    await persist();
  },
});
