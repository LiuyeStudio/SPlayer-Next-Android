import { describe, expect, it } from "vitest";
import type { Track } from "@shared/types/player";
import { buildFolderTree, countFolders, type FolderTreeSource } from "@/utils/folderTree";

/**
 * 造一条最小可用曲目
 * @param id - 曲目 id
 * @param path - 曲目路径
 * @returns 曲目对象
 */
const makeTrack = (id: string, path: string): Track =>
  ({ id, source: "local", title: id, artists: [], duration: 0, path }) as Track;

/**
 * 造一份平台层数据源
 * @param entries - 曲目 id 到「根 + 根内相对路径」的映射
 * @param labels - 根到展示名的映射
 * @returns 文件夹树数据源
 */
const makeSource = (
  entries: Record<string, [root: string, inner: string]>,
  labels: Record<string, string> = {},
): FolderTreeSource => ({
  locations: Object.fromEntries(
    Object.entries(entries).map(([id, [root, inner]]) => [id, { root, inner }]),
  ),
  labels,
});

describe("buildFolderTree", () => {
  it("有数据源时按相对路径建树，不把 content uri 拆成伪目录", () => {
    const tracks = [
      makeTrack("t1", "content://media/external/audio/media/1"),
      makeTrack("t2", "content://media/external/audio/media/2"),
    ];
    const source = makeSource(
      {
        t1: ["Music", "A/song1.mp3"],
        t2: ["Music", "A/song2.mp3"],
      },
      { Music: "Music" },
    );

    const tree = buildFolderTree(tracks, ["Music"], source);

    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("Music");
    expect(tree[0].path).toBe("Music");
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].name).toBe("A");
    expect(tree[0].children[0].path).toBe("Music/A");
    expect(tree[0].children[0].tracks).toHaveLength(2);
  });

  it("自身没有直接曲目的链路折叠成 A/B，最高一级直接落在含曲目的目录", () => {
    const tracks = [makeTrack("t1", "content://media/external/audio/media/1")];
    const source = makeSource({ t1: ["Music", "A/B/C/song.mp3"] }, { Music: "Music" });

    const tree = buildFolderTree(tracks, ["Music"], source);

    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].name).toBe("A/B/C");
    expect(tree[0].children[0].path).toBe("Music/A/B/C");
    expect(tree[0].children[0].children).toHaveLength(0);
    expect(tree[0].children[0].tracks).toHaveLength(1);
  });

  it("直接含曲目的目录不参与折叠，分叉目录也不折叠", () => {
    const tracks = [
      makeTrack("t1", "content://media/external/audio/media/1"),
      makeTrack("t2", "content://media/external/audio/media/2"),
      makeTrack("t3", "content://media/external/audio/media/3"),
    ];
    const source = makeSource(
      {
        t1: ["Music", "A/direct.mp3"],
        t2: ["Music", "A/B/deep.mp3"],
        t3: ["Music", "A/C/other.mp3"],
      },
      { Music: "Music" },
    );

    const tree = buildFolderTree(tracks, ["Music"], source);
    const root = tree[0].children[0];

    expect(root.name).toBe("A");
    expect(root.tracks).toHaveLength(3);
    expect(root.children.map((node) => node.name)).toEqual(["B", "C"]);
    expect(root.children[0].path).toBe("Music/A/B");
  });

  it("多个根的曲目各自成树，根标签取数据源", () => {
    const tracks = [
      makeTrack("t1", "content://media/external/audio/media/1"),
      makeTrack("t2", "content://com.android.externalstorage.documents/tree/1"),
    ];
    const source = makeSource(
      {
        t1: ["Music", "Album/song1.mp3"],
        t2: ["content://.../tree/primary%3ASDCard", "Lossless/song2.flac"],
      },
      { Music: "Music", "content://.../tree/primary%3ASDCard": "SDCard" },
    );

    const tree = buildFolderTree(tracks, ["Music"], source);

    expect(tree.map((node) => node.name).sort()).toEqual(["Music", "SDCard"]);
    expect(tree.find((node) => node.name === "SDCard")?.children[0].path).toBe("SDCard/Lossless");
  });

  it("缺少数据源时保持按绝对路径匹配扫描根的行为", () => {
    const tracks = [makeTrack("t1", "D:\\Music\\Album\\song.mp3")];

    const tree = buildFolderTree(tracks, ["D:\\Music"]);

    expect(tree[0].name).toBe("Music");
    expect(tree[0].path).toBe("D:/Music");
    expect(tree[0].children[0].name).toBe("Album");
    expect(tree[0].children[0].path).toBe("D:/Music/Album");
  });

  it("不在任何扫描根下的曲目挂到虚拟根", () => {
    const tracks = [makeTrack("t1", "E:/Other/song.mp3")];

    const tree = buildFolderTree(tracks, ["D:/Music"]);

    expect(tree[0].name).toBe("/");
    expect(tree[0].path).toBe("/");
    // 单链目录折叠后直接挂在虚拟根下
    expect(tree[0].children[0].name).toBe("E:/Other");
    expect(tree[0].children[0].path).toBe("/E:/Other");
  });
});

describe("countFolders", () => {
  it("递归统计折叠后的文件夹数", () => {
    const tracks = [
      makeTrack("t1", "content://media/external/audio/media/1"),
      makeTrack("t2", "content://media/external/audio/media/2"),
    ];
    const source = makeSource(
      {
        t1: ["Music", "A/B/song1.mp3"],
        t2: ["Music", "A/C/song2.mp3"],
      },
      { Music: "Music" },
    );

    const tree = buildFolderTree(tracks, ["Music"], source);

    // Music → A → B、C
    expect(countFolders(tree)).toBe(4);
  });
});
