/**
 * 曲库扫描根的物理范围判定
 *
 * MediaStore 顶层目录名与 SAF 树 uri 指向的可能是同一批物理文件，而曲目 id 由 uri 生成，
 * 两种形态会算出两个 id。这里把根换算成卷内路径后统一比较，让「同一个文件只属于一个根」
 * 成为可以在扫描、添加目录与旧快照清理三处复用的纯函数判定
 */

/** 共享存储的文档提供者，只有它能与 MediaStore 目录对应到同一批文件 */
const EXTERNAL_STORAGE_AUTHORITY = "com.android.externalstorage.documents";

/** 树 uri 中标记树根的片段 */
const TREE_MARKER = "/tree/";

/** 路径分隔符 */
const PATH_SEPARATOR = "/";

/** 解析 uri 片段转义失败时返回原文 */
const decodeSegment = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * 规范化目录路径，供跨来源比较
 * 大小写、百分号转义、反斜杠与重复斜杠都会让同一物理目录算出两个键
 * @param value - 目录名或路径
 * @returns 小写、解码、去首尾斜杠的路径
 */
export const normalizeScopePath = (value: string): string => {
  const decoded = decodeSegment(value).replace(/\\/g, PATH_SEPARATOR);
  const collapsed = decoded.replace(/\/{2,}/g, PATH_SEPARATOR);
  return collapsed.replace(/^\/+|\/+$/g, "").toLowerCase();
};

/**
 * 判断外层路径是否覆盖内层路径，两层相同也算覆盖
 * @param outer - 外层路径
 * @param inner - 内层路径
 * @returns 内层位于外层之内时为 true
 */
export const scopeCovers = (outer: string, inner: string): boolean =>
  outer.length > 0 && (outer === inner || inner.startsWith(`${outer}${PATH_SEPARATOR}`));

/**
 * 判断是否是 SAF 目录树地址
 * @param value - 目录地址
 * @returns content:// 且带树标识时为 true
 */
export const isStorageTreeUri = (value: string): boolean =>
  value.startsWith("content://") && value.includes(TREE_MARKER);

/**
 * 取出树 uri 的卷内路径
 * document id 形如 `primary:Music`、`1A2B-3C4D:Download/SPlayer`，第三方 provider 没有这套约定
 * @param uri - SAF 树 uri
 * @returns 形如 `primary:Music` 的路径，非树 uri 返回空串
 */
export const treeVolumePath = (uri: string): string => {
  const at = uri.indexOf(TREE_MARKER);
  if (at < 0) return "";
  const rest = uri.slice(at + TREE_MARKER.length);
  const end = rest.indexOf(PATH_SEPARATOR);
  return decodeSegment(end < 0 ? rest : rest.slice(0, end));
};

/**
 * 判断树 uri 是否指向共享存储，第三方 provider 的目录与 MediaStore 无对应关系
 * @param uri - SAF 树 uri
 * @returns 外部存储文档提供者时为 true
 */
export const isSharedStorageTree = (uri: string): boolean =>
  uri.startsWith(`content://${EXTERNAL_STORAGE_AUTHORITY}${TREE_MARKER}`);

/**
 * 取树根在卷内的路径，树根本身就是卷根时为空串
 * @param uri - SAF 树 uri
 * @returns 规范化后的卷内路径，如 `music/album`
 */
export const treeInnerScope = (uri: string): string => {
  if (!isSharedStorageTree(uri)) return "";
  const volumePath = treeVolumePath(uri);
  const at = volumePath.indexOf(":");
  return at < 0 ? "" : normalizeScopePath(volumePath.slice(at + 1));
};

/**
 * 把树目录条目换算成卷内路径
 * 保留原有大小写，便于与按 MediaStore 相对路径记录的排除规则比较
 * @param root - SAF 树 uri
 * @param relativePath - 文件相对树根的路径
 * @returns 形如 `Music/专辑/曲目.mp3` 的路径，非共享存储树返回空串
 */
export const treeFilePath = (root: string, relativePath: string): string => {
  if (!isSharedStorageTree(root)) return "";
  const volumePath = treeVolumePath(root);
  const at = volumePath.indexOf(":");
  const base = (at < 0 ? "" : volumePath.slice(at + 1)).replace(/^\/+|\/+$/g, "");
  const inner = relativePath.replace(/\\/g, PATH_SEPARATOR).replace(/^\/+|\/+$/g, "");
  if (!inner) return base;
  return base ? `${base}${PATH_SEPARATOR}${inner}` : inner;
};

/**
 * 判断树目录里的文件是否已被 MediaStore 顶层目录收录
 *
 * 公共 Music 目录既可能作为 MediaStore 顶层目录入配置，也可能被用户用目录选择器加成 SAF 树，
 * 两条路径各扫一次就会为同一物理文件写出两条 id 不同的曲目
 * @param root - SAF 树 uri
 * @param relativePath - 文件相对树根的路径
 * @param mediaDirs - 索引中已有曲目的 MediaStore 顶层目录
 * @param isExcluded - 判断文件是否被该 MediaStore 目录的排除规则挡掉
 * @returns 已被收录时为 true
 */
export const isTreeFileCoveredByMedia = (
  root: string,
  relativePath: string,
  mediaDirs: readonly string[],
  isExcluded: (mediaDir: string, filePath: string) => boolean,
): boolean => {
  const filePath = treeFilePath(root, relativePath);
  if (!filePath) return false;
  const top = normalizeScopePath(filePath.split(PATH_SEPARATOR)[0] ?? "");
  const dir = mediaDirs.find((item) => normalizeScopePath(item) === top);
  return dir ? !isExcluded(dir, filePath) : false;
};

/**
 * 判断树目录是否整个落在已收录曲目的 MediaStore 顶层目录内
 * @param root - SAF 树 uri
 * @param mediaDirs - 索引中已有曲目的 MediaStore 顶层目录
 * @returns 被目录完整覆盖时为 true
 */
export const isTreeRootCoveredByMedia = (root: string, mediaDirs: readonly string[]): boolean => {
  const inner = treeInnerScope(root);
  if (!inner) return false;
  return mediaDirs.some((dir) => scopeCovers(normalizeScopePath(dir), inner));
};

/**
 * 判断已配置的树目录是否已完整覆盖一个 MediaStore 顶层目录
 * @param dir - MediaStore 顶层目录名
 * @param trees - 已配置的树目录
 * @returns 该目录再单独加入只会重复入库时为 true
 */
export const isMediaDirCoveredByTree = (dir: string, trees: readonly string[]): boolean => {
  const scope = normalizeScopePath(dir);
  if (!scope) return false;
  return trees.some((root) => {
    if (!isSharedStorageTree(root)) return false;
    const inner = treeInnerScope(root);
    return inner === "" || scopeCovers(inner, scope);
  });
};

/**
 * 判断树目录是否与 MediaStore 顶层目录重叠
 * 两个根只要有一侧覆盖另一侧，同一批文件就会被扫两遍，只能留一个
 * @param root - SAF 树 uri
 * @param mediaDirs - 已配置的 MediaStore 顶层目录
 * @returns 任一侧覆盖另一侧时为 true
 */
export const treeOverlapsMediaDirs = (root: string, mediaDirs: readonly string[]): boolean => {
  if (!isSharedStorageTree(root)) return false;
  const inner = treeInnerScope(root);
  return mediaDirs.some((dir) => {
    const scope = normalizeScopePath(dir);
    if (!scope) return false;
    if (!inner) return true;
    return scopeCovers(scope, inner) || scopeCovers(inner, scope);
  });
};

/**
 * 判断外层树目录是否覆盖内层树目录，同一个根也算覆盖
 * @param outer - 外层树 uri
 * @param inner - 内层树 uri
 * @returns 内层位于外层之内时为 true
 */
export const treeContains = (outer: string, inner: string): boolean => {
  const base = normalizeScopePath(treeVolumePath(outer));
  const target = normalizeScopePath(treeVolumePath(inner));
  if (!base || !target) return false;
  return scopeCovers(base, target);
};

/**
 * 判断树目录是否已被另一个已配置的树目录覆盖
 * 嵌套的树根会把同一文件按树根各算一个 document uri，曲目 id 随之分裂，只能保留外层
 * @param root - 待判断的树 uri
 * @param trees - 已配置的树目录
 * @returns 被其他树覆盖时为 true
 */
export const isTreeRootNested = (root: string, trees: readonly string[]): boolean =>
  trees.some((other) => other !== root && treeContains(other, root));

/**
 * 判断新选的树目录与已配置的树目录是否重叠
 * @param candidate - 新选的树 uri
 * @param trees - 已配置的树目录
 * @returns 任一侧覆盖另一侧时为 true
 */
export const treesOverlap = (candidate: string, trees: readonly string[]): boolean =>
  trees.some(
    (other) =>
      other !== candidate && (treeContains(other, candidate) || treeContains(candidate, other)),
  );

/** 索引中一条曲目的归属记录 */
export interface TrackOwnership {
  /** 曲目 id */
  id: string;
  /** 所属根，MediaStore 顶层目录名或 SAF 树 uri */
  root: string;
  /** 相对根的路径 */
  relativePath: string;
}

/**
 * 计算被重复收录、需要从索引裁掉的曲目 id
 *
 * 同一物理文件被 MediaStore 顶层目录与覆盖它的树目录各收录一次时，MediaStore 那条优先保留，
 * 树目录那条按重复裁掉；旧版本留下的重复数据也由它清理
 * @param ownerships - 索引里的曲目归属
 * @param trees - 已配置的树目录
 * @param isExcluded - 判断文件是否被 MediaStore 目录的排除规则挡掉
 * @returns 需要裁掉的曲目 id
 */
export const shadowedTrackIds = (
  ownerships: readonly TrackOwnership[],
  trees: readonly string[],
  isExcluded: (mediaDir: string, filePath: string) => boolean,
): Set<string> => {
  const mediaDirs = [
    ...new Set(ownerships.filter((item) => !isStorageTreeUri(item.root)).map((item) => item.root)),
  ];
  const shadowed = new Set<string>();
  for (const ownership of ownerships) {
    if (!isStorageTreeUri(ownership.root)) continue;
    const covered =
      isTreeFileCoveredByMedia(ownership.root, ownership.relativePath, mediaDirs, isExcluded) ||
      isTreeRootNested(ownership.root, trees);
    if (covered) shadowed.add(ownership.id);
  }
  return shadowed;
};
