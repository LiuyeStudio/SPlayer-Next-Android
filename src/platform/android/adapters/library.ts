/**
 * 本地曲库 / 歌单 / 下载三组适配器的入口
 * 具体实现拆到 libraryApi / playlistsApi / downloadsApi，避免单文件互相引用
 */
export { createDownloadApi } from "./downloadsApi";
export { createLibraryApi } from "./libraryApi";
export { createPlaylistApi } from "./playlistsApi";
