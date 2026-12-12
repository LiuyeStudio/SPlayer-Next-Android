import { describe, expect, it } from "vitest";
import {
  isMediaDirCoveredByTree,
  isSharedStorageTree,
  isStorageTreeUri,
  isTreeFileCoveredByMedia,
  isTreeRootCoveredByMedia,
  isTreeRootNested,
  normalizeScopePath,
  scopeCovers,
  shadowedTrackIds,
  treeContains,
  treeFilePath,
  treeInnerScope,
  treeOverlapsMediaDirs,
  treeVolumePath,
  treesOverlap,
  type TrackOwnership,
} from "./libraryScope";

/** 公共 Music 目录被用户用目录选择器加成 SAF 树后的 uri */
const TREE_MUSIC = "content://com.android.externalstorage.documents/tree/primary%3AMusic";

/** Music 下的子目录树，属于同一批文件的下层根 */
const TREE_MUSIC_ALBUMS =
  "content://com.android.externalstorage.documents/tree/primary%3AMusic%2FAlbums";

/** 整个主卷的树根 */
const TREE_STORAGE_ROOT = "content://com.android.externalstorage.documents/tree/primary%3A";

/** 与 Music 无关的另一棵树 */
const TREE_DOWNLOAD =
  "content://com.android.externalstorage.documents/tree/primary%3ADownload%2FSPlayer";

/** 第三方网盘 provider 的树，与 MediaStore 没有对应关系 */
const TREE_DRIVE_MUSIC = "content://com.google.android.apps.docs.storage/tree/abc%3AMusic";

/** 不命中任何排除规则 */
const notExcluded = (): boolean => false;

/**
 * 构造 MediaStore 收录的曲目归属
 * @param id - 曲目 id
 * @param dir - MediaStore 顶层目录名
 * @param inner - 目录内相对路径，带尾斜杠以对齐 MediaStore 的 relativePath
 * @returns 归属记录
 */
const mediaOwnership = (id: string, dir: string, inner = ""): TrackOwnership => ({
  id,
  root: dir,
  relativePath: `${dir}/${inner}`,
});

/**
 * 构造树目录收录的曲目归属
 * @param id - 曲目 id
 * @param root - SAF 树 uri
 * @param relativePath - 文件相对树根的路径
 * @returns 归属记录
 */
const treeOwnership = (id: string, root: string, relativePath: string): TrackOwnership => ({
  id,
  root,
  relativePath,
});

describe("扫描根物理范围判定", () => {
  it("MediaStore 目录名与 SAF 树 uri 换算到同一条卷内路径", () => {
    expect(treeVolumePath(TREE_MUSIC)).toBe("primary:Music");
    expect(treeInnerScope(TREE_MUSIC)).toBe("music");
    expect(treeInnerScope(TREE_MUSIC_ALBUMS)).toBe("music/albums");
    expect(treeInnerScope(TREE_STORAGE_ROOT)).toBe("");
    expect(normalizeScopePath(treeFilePath(TREE_MUSIC, "Album A/song.mp3"))).toBe(
      normalizeScopePath("Music/Album A/song.mp3"),
    );
  });

  it("大小写、百分号转义与重复斜杠不影响同一目录的判定", () => {
    expect(normalizeScopePath("Music//Album A/")).toBe("music/album a");
    expect(normalizeScopePath("primary%3AMusic")).toBe("primary:music");
    expect(
      treeInnerScope("content://com.android.externalstorage.documents/tree/primary%3Amusic"),
    ).toBe("music");
    expect(scopeCovers("music", "music/album a")).toBe(true);
    expect(scopeCovers("music", "music2")).toBe(false);
    expect(scopeCovers("", "music")).toBe(false);
  });

  it("非共享存储的树目录不参与遮挡，普通目录名不会被当成树", () => {
    expect(isStorageTreeUri(TREE_MUSIC)).toBe(true);
    expect(isStorageTreeUri("Music")).toBe(false);
    expect(isSharedStorageTree(TREE_DRIVE_MUSIC)).toBe(false);
    expect(
      isTreeFileCoveredByMedia(TREE_DRIVE_MUSIC, "Music/song.mp3", ["Music"], notExcluded),
    ).toBe(false);
    expect(treeFilePath(TREE_DRIVE_MUSIC, "Music/song.mp3")).toBe("");
  });

  it("覆盖 MediaStore 目录的树目录不再重复收录其中的文件", () => {
    expect(isTreeFileCoveredByMedia(TREE_MUSIC, "Album A/song.mp3", ["Music"], notExcluded)).toBe(
      true,
    );
    expect(isTreeFileCoveredByMedia(TREE_MUSIC_ALBUMS, "song.mp3", ["Music"], notExcluded)).toBe(
      true,
    );
    expect(isTreeRootCoveredByMedia(TREE_MUSIC, ["Music"])).toBe(true);
    expect(isTreeRootCoveredByMedia(TREE_MUSIC_ALBUMS, ["Music"])).toBe(true);
    expect(isTreeRootCoveredByMedia(TREE_DOWNLOAD, ["Music"])).toBe(false);
    expect(isTreeFileCoveredByMedia(TREE_DOWNLOAD, "song.mp3", ["Music"], notExcluded)).toBe(false);
  });

  it("整卷树只让出落在 MediaStore 目录内的文件", () => {
    expect(isTreeRootCoveredByMedia(TREE_STORAGE_ROOT, ["Music"])).toBe(false);
    expect(
      isTreeFileCoveredByMedia(TREE_STORAGE_ROOT, "Music/song.mp3", ["Music"], notExcluded),
    ).toBe(true);
    expect(
      isTreeFileCoveredByMedia(TREE_STORAGE_ROOT, "Download/song.mp3", ["Music"], notExcluded),
    ).toBe(false);
  });

  it("被排除的子目录不参与遮挡", () => {
    const excluded = (mediaDir: string, filePath: string): boolean =>
      mediaDir === "Music" && filePath.startsWith("Music/Podcast");
    expect(isTreeFileCoveredByMedia(TREE_MUSIC, "Podcast/episode.mp3", ["Music"], excluded)).toBe(
      false,
    );
    expect(isTreeFileCoveredByMedia(TREE_MUSIC, "Album A/song.mp3", ["Music"], excluded)).toBe(
      true,
    );
  });

  it("添加目录时按物理范围拒绝重叠的根", () => {
    expect(treeOverlapsMediaDirs(TREE_MUSIC, ["Music"])).toBe(true);
    expect(treeOverlapsMediaDirs(TREE_MUSIC_ALBUMS, ["Music"])).toBe(true);
    expect(treeOverlapsMediaDirs(TREE_STORAGE_ROOT, ["Music"])).toBe(true);
    expect(treeOverlapsMediaDirs(TREE_DOWNLOAD, ["Music"])).toBe(false);
    expect(isMediaDirCoveredByTree("Music", [TREE_MUSIC])).toBe(true);
    expect(isMediaDirCoveredByTree("Music", [TREE_MUSIC_ALBUMS])).toBe(false);
    expect(isMediaDirCoveredByTree("Music", [TREE_STORAGE_ROOT])).toBe(true);
    expect(isMediaDirCoveredByTree("Music", [TREE_DOWNLOAD])).toBe(false);
  });

  it("嵌套的树根双向判定为重叠，兄弟目录不算重叠", () => {
    expect(treeContains(TREE_MUSIC, TREE_MUSIC_ALBUMS)).toBe(true);
    expect(treeContains(TREE_MUSIC_ALBUMS, TREE_MUSIC)).toBe(false);
    expect(treeContains(TREE_MUSIC, TREE_MUSIC)).toBe(true);
    expect(treesOverlap(TREE_MUSIC, [TREE_MUSIC_ALBUMS])).toBe(true);
    expect(treesOverlap(TREE_MUSIC_ALBUMS, [TREE_MUSIC])).toBe(true);
    expect(treesOverlap(TREE_MUSIC, [TREE_DOWNLOAD])).toBe(false);
    expect(
      treesOverlap("content://com.android.externalstorage.documents/tree/1A2B-3C4D%3AMusic", [
        TREE_MUSIC,
      ]),
    ).toBe(false);
    expect(isTreeRootNested(TREE_MUSIC_ALBUMS, [TREE_MUSIC])).toBe(true);
    expect(isTreeRootNested(TREE_MUSIC, [TREE_MUSIC])).toBe(false);
  });
});

describe("曲库重复收录清理", () => {
  it("同一文件被两种 uri 收录时只裁掉树目录那条", () => {
    const ownerships: TrackOwnership[] = [
      mediaOwnership("media-1", "Music", "Album A/"),
      treeOwnership("tree-1", TREE_MUSIC, "Album A/song.mp3"),
    ];
    const shadowed = shadowedTrackIds(ownerships, [TREE_MUSIC], notExcluded);
    expect([...shadowed]).toEqual(["tree-1"]);
  });

  it("重复扫描同一批文件结果稳定，清理后不再有可裁条目", () => {
    const scan = (): TrackOwnership[] => [
      mediaOwnership("media-1", "Music", "Album A/"),
      mediaOwnership("media-2", "Music", ""),
      treeOwnership("tree-1", TREE_MUSIC, "Album A/song.mp3"),
      treeOwnership("tree-2", TREE_MUSIC, "song.mp3"),
    ];
    const trees = [TREE_MUSIC];
    const first = shadowedTrackIds(scan(), trees, notExcluded);
    const second = shadowedTrackIds(scan(), trees, notExcluded);
    expect([...first].sort()).toEqual(["tree-1", "tree-2"]);
    expect(second).toEqual(first);
    const healed = scan().filter((item) => !first.has(item.id));
    expect(shadowedTrackIds(healed, trees, notExcluded).size).toBe(0);
    expect(healed.map((item) => item.id)).toEqual(["media-1", "media-2"]);
  });

  it("旧快照里并存的重复条目被裁掉，树目录独有的曲目保留", () => {
    const legacy: TrackOwnership[] = [
      mediaOwnership("media-1", "Music", "Album A/"),
      treeOwnership("tree-1", TREE_MUSIC, "Album A/song.mp3"),
      treeOwnership("tree-2", TREE_MUSIC, "Radio/interview.mp3"),
    ];
    const shadowed = shadowedTrackIds(legacy, [TREE_MUSIC], (_dir, path) =>
      path.startsWith("Music/Radio"),
    );
    expect([...shadowed]).toEqual(["tree-1"]);
    expect(legacy.filter((item) => !shadowed.has(item.id)).map((item) => item.id)).toEqual([
      "media-1",
      "tree-2",
    ]);
  });

  it("整卷树按文件所在顶层目录逐条让位", () => {
    const ownerships: TrackOwnership[] = [
      mediaOwnership("media-1", "Music", ""),
      treeOwnership("tree-1", TREE_STORAGE_ROOT, "Music/song.mp3"),
      treeOwnership("tree-2", TREE_STORAGE_ROOT, "Download/song.mp3"),
    ];
    const shadowed = shadowedTrackIds(ownerships, [TREE_STORAGE_ROOT], notExcluded);
    expect([...shadowed]).toEqual(["tree-1"]);
  });

  it("旧快照里嵌套的树根只保留外层收录的曲目", () => {
    const ownerships: TrackOwnership[] = [
      treeOwnership("outer-1", TREE_MUSIC, "Albums/song.mp3"),
      treeOwnership("inner-1", TREE_MUSIC_ALBUMS, "song.mp3"),
    ];
    const shadowed = shadowedTrackIds(ownerships, [TREE_MUSIC, TREE_MUSIC_ALBUMS], notExcluded);
    expect([...shadowed]).toEqual(["inner-1"]);
  });
});
