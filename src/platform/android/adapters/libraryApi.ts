import { ErrorCode } from "@shared/types/errors";
import type { LibraryApi, LibraryQuickSearchResult } from "@shared/types/library";
import type { IpcResponse, Track } from "@shared/types/player";
import type { TrackTags } from "@shared/types/tagEditor";
import type { AlbumSummary, ArtistSummary } from "@shared/types/library";
import {
  addScanDir,
  albumList,
  albumTracks,
  allTracks,
  artistList,
  artistTracks,
  cancelScan,
  deleteTracks,
  fetchArtistAvatar,
  getScanDirs,
  isScanning,
  pickCoverImage,
  prefetchArtistAvatars,
  quickSearch,
  randomTrack,
  randomTracks,
  readTags,
  removeScanDir,
  scanLibrary,
  searchTracks,
  subscribeScanProgress,
  trackCount,
  tracksByIds,
  writeTags,
} from "./libraryIndex";

/**
 * 成功响应
 * @param data - 返回数据
 * @returns IPC 响应
 */
const ok = <T>(data: T): IpcResponse<T> => ({ success: true, data });

/**
 * 无数据成功响应
 * @returns IPC 响应
 */
const done = (): IpcResponse => ({ success: true });

/**
 * 失败响应
 * @param error - 错误码
 * @returns IPC 响应
 */
const fail = (error: ErrorCode): IpcResponse<never> => ({ success: false, error });

/**
 * 创建 Android 曲库 API
 * 索引来自 MediaStore 扫描结果的 JSON 快照，语义对齐桌面 library IPC
 * @returns 曲库 API 实现
 */
export const createLibraryApi = (): LibraryApi => ({
  scan: async (_incremental?: boolean) => {
    // MediaStore 枚举本身很快，增量语义只影响体积，这里始终全量重建索引
    const result = await scanLibrary();
    return result.ok ? done() : fail(result.error ?? ErrorCode.UNKNOWN);
  },
  cancelScan: async () => {
    cancelScan();
    return done();
  },
  getTracks: async () => ok(await allTracks()),
  getAlbums: async (): Promise<IpcResponse<AlbumSummary[]>> => ok(await albumList()),
  getArtists: async (): Promise<IpcResponse<ArtistSummary[]>> => ok(await artistList()),
  getAlbumTracks: async (albumName: string): Promise<IpcResponse<Track[]>> =>
    ok(await albumTracks(albumName)),
  getArtistTracks: async (artistName: string): Promise<IpcResponse<Track[]>> =>
    ok(await artistTracks(artistName)),
  getTracksByIds: async (ids: string[]): Promise<IpcResponse<Track[]>> =>
    ok(await tracksByIds(ids)),
  searchTracks: async (query: string): Promise<IpcResponse<Track[]>> =>
    ok(await searchTracks(query)),
  quickSearch: async (keyword: string): Promise<IpcResponse<LibraryQuickSearchResult>> =>
    ok(await quickSearch(keyword)),
  getTrackCount: async () => ok(await trackCount()),
  getRandomTrack: async (): Promise<IpcResponse<Track | null>> => ok(await randomTrack()),
  getRandomTracks: async (limit: number): Promise<IpcResponse<Track[]>> =>
    ok(await randomTracks(limit)),
  isScanning: async () => ok(isScanning()),
  addScanDir: async (dir?: string) => {
    const result = await addScanDir(dir);
    return result.ok && result.dir ? ok(result.dir) : fail(result.error ?? ErrorCode.UNKNOWN);
  },
  removeScanDir: async (dir: string) => {
    const result = await removeScanDir(dir);
    return result.ok ? done() : fail(result.error ?? ErrorCode.UNKNOWN);
  },
  getScanDirs: async () => ok(getScanDirs()),
  deleteTracks: async (paths: string[]) => ok(await deleteTracks(paths)),
  readTags: async (path: string): Promise<IpcResponse<TrackTags>> => {
    const result = await readTags(path);
    return "error" in result ? fail(result.error) : ok(result);
  },
  writeTags: async (edits) => ok(await writeTags(edits)),
  pickCoverImage: async () => {
    const result = await pickCoverImage();
    return "error" in result ? fail(result.error) : ok(result);
  },
  fetchArtistAvatar: async (artistName: string): Promise<IpcResponse<string | null>> =>
    ok(await fetchArtistAvatar(artistName)),
  prefetchArtistAvatars: async (
    artistNames: string[],
  ): Promise<IpcResponse<Record<string, string>>> => ok(await prefetchArtistAvatars(artistNames)),
  onScanProgress: (callback) => subscribeScanProgress(callback),
});
