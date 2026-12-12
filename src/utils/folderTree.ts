import type { Track } from "@shared/types/player";
import type { FolderNode } from "@/types/folder";

/** 曲目在所属扫描根内的位置 */
export interface TrackLocation {
  /** 所属根，MediaStore 顶层目录名或 SAF 树 uri */
  root: string;
  /** 相对根的路径，末段为文件名 */
  inner: string;
}

/**
 * 文件夹树的数据源，由平台层提供
 * Android 上索引记录的曲目路径是 content uri，与扫描根永远匹配不上，只能靠这份相对路径建树
 */
export interface FolderTreeSource {
  /** 曲目 id 到位置的映射 */
  locations: Record<string, TrackLocation>;
  /** 扫描根到展示名的映射，缺省时取目录名 */
  labels?: Record<string, string>;
}

/**
 * 路径分隔归一化为正斜杠
 * @param p - 路径
 * @returns 归一化后的路径
 */
const normalizePath = (p: string): string => p.replace(/\\/g, "/");

/**
 * 取目录名
 * @param p - 路径
 * @returns 目录名
 */
const folderBasename = (p: string): string => {
  const norm = normalizePath(p).replace(/\/$/, "");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
};

/**
 * 拼接展示路径，虚拟根 "/" 不再追加前导斜杠
 * @param parentPath - 父级展示路径
 * @param name - 当前目录名
 * @returns 展示路径
 */
const joinDisplayPath = (parentPath: string, name: string): string =>
  parentPath === "/" ? `/${name}` : `${parentPath}/${name}`;

/**
 * 把扁平的曲目列表按目录结构构建成森林
 * - 有数据源时按「扫描根 + 根内相对路径」建树，根节点展示名取 labels，不出现 content uri 拆出的伪目录
 * - 无数据源时以 scanDirs 作最长前缀匹配，不在任何扫描根下的曲目挂到虚拟根 "/"
 * - 每个 FolderNode 的 tracks 字段累积自身及子目录下的全部曲目
 * - 自身没有直接曲目且只有单个子目录的链路会被折叠，展示名成为 A/B 形式的相对路径
 * @param tracks - 曲目列表
 * @param scanDirs - 扫描目录列表
 * @param source - 平台层提供的相对路径数据源，缺省时按曲目绝对路径匹配
 * @returns 文件夹树
 */
export const buildFolderTree = (
  tracks: readonly Track[],
  scanDirs: readonly string[],
  source?: FolderTreeSource,
): FolderNode[] => {
  if (tracks.length === 0) return [];
  const roots = new Map<string, FolderNode>();
  const childIndex = new Map<FolderNode, Map<string, FolderNode>>();
  const directCount = new Map<FolderNode, number>();

  const findScanRoot = (trackPath: string): string => {
    const norm = normalizePath(trackPath);
    let matched = "";
    for (const dir of scanDirs) {
      const dirNorm = normalizePath(dir).replace(/\/$/, "");
      if (norm.startsWith(dirNorm + "/") && dirNorm.length > matched.length) {
        matched = dirNorm;
      }
    }
    return matched || "/";
  };

  /**
   * 取父目录下名为 name 的子目录，不存在时创建
   * @param parent - 父目录
   * @param name - 子目录名
   * @returns 子目录节点
   */
  const ensureChild = (parent: FolderNode, name: string): FolderNode => {
    let index = childIndex.get(parent);
    if (!index) {
      index = new Map();
      childIndex.set(parent, index);
    }
    const existing = index.get(name);
    if (existing) return existing;
    const node: FolderNode = {
      name,
      path: joinDisplayPath(parent.path, name),
      children: [],
      tracks: [],
    };
    index.set(name, node);
    parent.children.push(node);
    return node;
  };

  for (const track of tracks) {
    // CUE 虚拟分轨的 path 是 cue://... 协议路径，按其真实容器文件路径归入磁盘目录
    const diskPath = track.cueAudioPath ?? track.path;
    if (!diskPath) continue;
    const fullPath = normalizePath(diskPath);
    const located = source?.locations[track.id];
    const rootKey = located?.root ?? findScanRoot(fullPath);
    let rootNode = roots.get(rootKey);
    if (!rootNode) {
      const rootName = located
        ? (source?.labels?.[located.root] ?? (folderBasename(located.root) || located.root))
        : folderBasename(rootKey) || rootKey;
      rootNode = {
        name: rootName,
        // 数据源的根没有可展示的宿主机路径，展示名同时作为路径前缀；无数据源时保留绝对路径
        path: located ? rootName : rootKey,
        children: [],
        tracks: [],
      };
      roots.set(rootKey, rootNode);
    }

    const relative = located
      ? located.inner
      : rootKey === "/"
        ? fullPath.replace(/^\//, "")
        : fullPath.slice(rootKey.length + 1);
    const segments = relative.split("/").filter(Boolean);
    // 最后一段是文件名，去掉后剩下的就是文件夹链
    segments.pop();

    const chain: FolderNode[] = [rootNode];
    for (const seg of segments) chain.push(ensureChild(chain[chain.length - 1], seg));
    const folder = chain[chain.length - 1];
    directCount.set(folder, (directCount.get(folder) ?? 0) + 1);
    // 自下而上把曲目累计到所有祖先文件夹
    for (const node of chain) node.tracks.push(track);
  }

  /**
   * 折叠自身没有直接曲目且只有单个子目录的链路
   * 折叠后该层直接落在含音乐文件的目录上，展示名即 A/B 形式的相对路径
   * @param node - 待折叠节点
   * @returns 折叠后替代该节点的节点
   */
  const foldChain = (node: FolderNode): FolderNode => {
    node.children = node.children.map(foldChain);
    let current = node;
    while ((directCount.get(current) ?? 0) === 0 && current.children.length === 1) {
      const only = current.children[0];
      only.name = `${current.name}/${only.name}`;
      current = only;
    }
    return current;
  };

  // 根节点本身保留展示名，折叠只发生在根以下
  for (const root of roots.values()) root.children = root.children.map(foldChain);

  // 自然排序
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const sortChildren = (node: FolderNode): void => {
    node.children.sort((a, b) => collator.compare(a.name, b.name));
    for (const child of node.children) sortChildren(child);
  };
  const result = [...roots.values()];
  result.sort((a, b) => collator.compare(a.name, b.name));
  for (const root of result) sortChildren(root);
  return result;
};

/**
 * 统计文件夹总数（递归）
 * @param tree - 文件夹树
 * @returns 文件夹总数
 */
export const countFolders = (tree: readonly FolderNode[]): number => {
  let count = 0;
  const walk = (nodes: readonly FolderNode[]): void => {
    for (const node of nodes) {
      count++;
      walk(node.children);
    }
  };
  walk(tree);
  return count;
};
