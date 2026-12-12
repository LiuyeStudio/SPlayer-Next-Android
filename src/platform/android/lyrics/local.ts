/**
 * 本地歌词
 *
 * 先看音频同目录的外挂歌词，未命中时再扫设置里的歌词库目录；内嵌歌词已由原生媒体探测
 * 随 `TrackDetail.embeddedLyric` 带出。SAF 树曲目没有 MediaStore 的同目录匹配能力，
 * 改由存储层列目录、读文本得到候选
 */

import type { LyricFormat } from "lyric-kit";
import type { Track } from "@shared/types/player";
import { libraryPlugin } from "../plugins/library";
import { getConfigValue } from "../core/settings-store";
import { listStorageDir, readStorageText } from "../core/storage-dir";
import { lookupStorageLocation } from "../adapters/libraryIndex";

/** 扩展名到歌词格式的映射，`txt` 视为纯文本歌词 */
const SIDECAR_FORMATS: Record<string, LyricFormat> = {
  lrc: "lrc",
  txt: "lrc",
  ttml: "ttml",
  lys: "lys",
  qrc: "qrc",
  krc: "krc",
  yrc: "yrc",
  ass: "ass",
  srt: "srt",
};

/** 歌词库认可的格式，与桌面端的歌词库一致 */
const REPO_FORMATS: Record<string, LyricFormat> = {
  ttml: "ttml",
  lrc: "lrc",
  lys: "lys",
  ass: "ass",
  srt: "srt",
};

/** 文件名尾部的数字 id，兼容 `<id>.lrc` 与 `<任意前缀>.<id>.lrc` */
const FILE_ID = /(?:^|\.)(\d+)\.[^.]+$/;

/** 歌词库目录递归深度上限 */
const REPO_DEPTH = 4;

/** 歌词库列举缓存保留的目录数 */
const REPO_LISTING_LIMIT = 8;

/** 歌词库文件元信息缓存保留的条目数 */
const REPO_META_LIMIT = 2000;

/** XML 命名实体 */
const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** 外挂歌词文件 */
export interface ExternalLyricFile {
  /** 可读地址，content:// 或 file:// */
  path: string;
  /** 歌词格式 */
  format: LyricFormat;
}

/** 待读取的外挂歌词来源 */
type SidecarCandidate =
  | { kind: "native"; path: string; format: LyricFormat }
  | { kind: "storage"; root: string; relativePath: string; format: LyricFormat };

/** 歌词库里的一个歌词文件 */
interface RepoFile {
  /** 歌词库根目录 */
  root: string;
  /** 相对根目录的路径 */
  relativePath: string;
  /** 文件名 */
  name: string;
  /** 歌词格式 */
  format: LyricFormat;
}

/** 歌词文件头部读到的元信息 */
interface RepoMeta {
  /** 曲名 */
  title: string;
  /** 歌手 */
  artist: string;
}

/** 歌词库目录的缓存内容 */
interface RepoCacheEntry {
  /** 目录下的歌词文件 */
  files: RepoFile[];
  /** 按曲名归一化后的索引，首次需要元信息匹配时建立 */
  titles?: Map<string, Array<{ file: RepoFile; artist: string }>>;
}

const repoCache = new Map<string, RepoCacheEntry>();
const repoMetaCache = new Map<string, RepoMeta>();

/** 当前缓存对应的歌词库目录组合，目录配置变化时整体失效 */
let repoRootsKey = "";

/**
 * 提取用于列表显示的末段名称
 * @param target - 路径
 * @returns 末段
 */
const lastSegment = (target: string): string => target.slice(target.lastIndexOf("/") + 1);

/**
 * 解码 uri 片段，转义不完整时保留原文
 * @param value - 待解码片段
 * @returns 解码结果
 */
const decodeSegment = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * 取文件扩展名
 * @param name - 文件名
 * @returns 小写扩展名，无扩展名时为空串
 */
const extensionOf = (name: string): string => {
  const index = name.lastIndexOf(".");
  return index < 0 ? "" : name.slice(index + 1).toLowerCase();
};

/**
 * 去掉文件名扩展名
 * @param name - 文件名
 * @returns 不含扩展名的名称
 */
const stripExtension = (name: string): string => name.replace(/\.[^./]+$/, "");

/**
 * 由文件名推断歌词格式
 * @param name - 文件名
 * @returns 歌词格式，扩展名不受支持时为 null
 */
const formatOfName = (name: string): LyricFormat | null =>
  SIDECAR_FORMATS[extensionOf(name)] ?? null;

/**
 * 字符串归一化，与桌面端歌词库的匹配口径一致
 * @param text - 原文
 * @returns 去掉标点与空白并转小写的结果
 */
const normalize = (text: string | undefined | null): string => {
  if (!text) return "";
  return text.toLowerCase().replace(/[、&;，,/|()·・\s\-_'"‘’“”`~!?？！.。]+/g, "");
};

/**
 * 解码 XML 命名实体与数字实体
 * @param text - 含实体的文本
 * @returns 解码结果
 */
const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1]?.toLowerCase() === "x";
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    }
    return XML_ENTITIES[body.toLowerCase()] ?? entity;
  });

/**
 * 读取标签的属性值
 * @param tag - 标签原文
 * @param name - 属性名
 * @returns 属性值，缺失时为 undefined
 */
const readAttr = (tag: string, name: string): string | undefined => {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  const raw = match?.[1] ?? match?.[2];
  return raw ? decodeEntities(raw) : undefined;
};

/**
 * 把值写入有界缓存，超出上限时淘汰最早写入的键
 * @param cache - 缓存表
 * @param key - 缓存键
 * @param value - 缓存值
 * @param limit - 条目上限
 */
const rememberCache = <K, V>(cache: Map<K, V>, key: K, value: V, limit: number): void => {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size <= limit) return;
  const oldest = cache.keys().next();
  if (!oldest.done) cache.delete(oldest.value);
};

/**
 * 按格式优先级取排名
 * @param format - 歌词格式
 * @param order - 用户设置的格式顺序
 * @returns 排名，未列入顺序时排在最后
 */
const rankOfFormat = (format: LyricFormat, order: readonly LyricFormat[]): number => {
  const index = order.indexOf(format);
  return index < 0 ? order.length : index;
};

/**
 * 列出音频同目录的外挂歌词文件
 * @param uri - 音频地址
 * @returns 歌词文件列表，目录不可读时为空数组
 */
export const findSidecarLyricFiles = async (uri: string): Promise<ExternalLyricFile[]> => {
  try {
    const { items } = await libraryPlugin.findSidecarLyrics({ uri });
    return items.flatMap((item) => {
      const format = formatOfName(item.name);
      return format ? [{ path: item.path, format }] : [];
    });
  } catch (error) {
    console.warn("[lyrics] 查找外挂歌词失败", error);
    return [];
  }
};

/**
 * 读取歌词文件文本
 * @param uri - 歌词文件地址
 * @returns 歌词文本，读取失败或为空时为 null
 */
export const readLyricText = async (uri: string): Promise<string | null> => {
  try {
    const { text } = await libraryPlugin.readLyricText({ uri });
    return text.trim() ? text : null;
  } catch (error) {
    console.warn("[lyrics] 读取歌词文件失败", error);
    return null;
  }
};

/**
 * 通过存储层读取文本，目录离线或权限失效时返回空串
 * @param root - 目录地址
 * @param relativePath - 相对目录地址的路径
 * @returns 文件文本
 */
const readStorageTextSafe = async (root: string, relativePath: string): Promise<string> => {
  try {
    return await readStorageText(root, relativePath);
  } catch (error) {
    console.warn("[lyrics] 读取存储目录文件失败", error);
    return "";
  }
};

/**
 * 列出树目录曲目同目录的外挂歌词，候选口径为同名文件加任意后缀
 * @param root - 树 uri
 * @param relativePath - 曲目相对树根的路径
 * @returns 歌词候选，目录不可读时为空数组
 */
const findTreeSidecarFiles = async (
  root: string,
  relativePath: string,
): Promise<SidecarCandidate[]> => {
  const parent = relativePath.includes("/")
    ? relativePath.slice(0, relativePath.lastIndexOf("/"))
    : "";
  const base = stripExtension(lastSegment(relativePath));
  try {
    const entries = await listStorageDir(root, parent || undefined);
    return entries.flatMap((entry) => {
      if (entry.isDirectory || !entry.name.startsWith(`${base}.`)) return [];
      const format = formatOfName(entry.name);
      const relative = parent ? `${parent}/${entry.name}` : entry.name;
      return format ? [{ kind: "storage" as const, root, relativePath: relative, format }] : [];
    });
  } catch (error) {
    console.warn("[lyrics] 查找树目录外挂歌词失败", error);
    return [];
  }
};

/**
 * 读取一个外挂歌词候选
 * @param candidate - 歌词候选
 * @returns 歌词文本，读取失败或为空时为 null
 */
const readSidecar = async (candidate: SidecarCandidate): Promise<string | null> => {
  if (candidate.kind === "native") return readLyricText(candidate.path);
  const text = await readStorageTextSafe(candidate.root, candidate.relativePath);
  return text.trim() ? text : null;
};

/**
 * 按格式优先级取第一个非空的候选文本
 * @param candidates - 歌词候选
 * @param order - 用户设置的格式顺序
 * @returns 歌词文本，全部为空时返回 null
 */
const readSidecarByFormat = async (
  candidates: SidecarCandidate[],
  order: readonly LyricFormat[],
): Promise<string | null> => {
  const sorted = [...candidates].sort(
    (left, right) => rankOfFormat(left.format, order) - rankOfFormat(right.format, order),
  );
  for (const candidate of sorted) {
    const text = await readSidecar(candidate);
    if (text) return text;
  }
  return null;
};

/**
 * 读取配置里的歌词库目录，仅在开启本地歌词覆盖时生效
 * @returns 目录地址列表
 */
const readRepoRoots = (): string[] => {
  if (!getConfigValue("localLyric.enableLocalLyricOverride")) return [];
  const dirs = getConfigValue("localLyric.repoDirs");
  if (!Array.isArray(dirs)) return [];
  return dirs.filter((dir): dir is string => typeof dir === "string" && dir.length > 0);
};

/**
 * 目录配置变化时清空歌词库缓存
 * @param roots - 当前配置的歌词库目录
 */
const syncRepoRoots = (roots: string[]): void => {
  const key = roots.join("\n");
  if (key === repoRootsKey) return;
  repoRootsKey = key;
  repoCache.clear();
  repoMetaCache.clear();
};

/**
 * 递归列举歌词库目录里的歌词文件
 * @param root - 歌词库目录
 * @returns 歌词文件列表，深度按 `REPO_DEPTH` 截断
 */
const collectRepoFiles = async (root: string): Promise<RepoFile[]> => {
  const found: RepoFile[] = [];
  const pending: Array<{ dir: string; depth: number }> = [{ dir: "", depth: 0 }];
  for (let index = 0; index < pending.length; index += 1) {
    const { dir, depth } = pending[index];
    const entries = await listStorageDir(root, dir || undefined);
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const relativePath = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory) {
        if (depth < REPO_DEPTH) pending.push({ dir: relativePath, depth: depth + 1 });
        continue;
      }
      const format = REPO_FORMATS[extensionOf(entry.name)];
      if (format) found.push({ root, relativePath, name: entry.name, format });
    }
  }
  return found;
};

/**
 * 取歌词库目录的缓存内容，缺失时列举一次
 * @param root - 歌词库目录
 * @returns 目录缓存内容
 */
const getRepoEntry = async (root: string): Promise<RepoCacheEntry> => {
  const cached = repoCache.get(root);
  if (cached) return cached;
  const entry: RepoCacheEntry = { files: await collectRepoFiles(root) };
  rememberCache(repoCache, root, entry, REPO_LISTING_LIMIT);
  return entry;
};

/**
 * 读取歌词文件头部的曲名与歌手
 * @param file - 歌词库文件
 * @returns 元信息，ass 与 srt 不读头部
 */
const getRepoMeta = async (file: RepoFile): Promise<RepoMeta> => {
  const key = `${file.root}|${file.relativePath}`;
  const cached = repoMetaCache.get(key);
  if (cached) return cached;
  const meta: RepoMeta = { title: "", artist: "" };
  if (file.format === "ttml" || file.format === "lrc" || file.format === "lys") {
    const text = await readStorageTextSafe(file.root, file.relativePath);
    const source = file.format === "ttml" ? text.slice(0, 8000) : text.slice(0, 4096);
    if (file.format === "ttml") {
      for (const tag of source.matchAll(/<amll:meta\b[^>]*>/gi)) {
        const name = readAttr(tag[0], "key");
        const value = readAttr(tag[0], "value");
        if (!name || !value) continue;
        if (name === "musicName") meta.title = value;
        else if (name === "artists") meta.artist = value;
      }
    } else {
      for (const [, name, value] of source.matchAll(/^[ \t]*\[(ti|ar):(.+?)\][ \t]*\r?$/gim)) {
        if (!value.trim()) continue;
        if (name.toLowerCase() === "ti") meta.title = value;
        else meta.artist = value;
      }
    }
  }
  rememberCache(repoMetaCache, key, meta, REPO_META_LIMIT);
  return meta;
};

/**
 * 按曲名建立歌词库索引，首次需要元信息匹配时建立并缓存在目录缓存里
 * @param entry - 目录缓存内容
 * @returns 归一化曲名到候选文件的索引
 */
const getRepoTitleIndex = async (
  entry: RepoCacheEntry,
): Promise<Map<string, Array<{ file: RepoFile; artist: string }>>> => {
  if (entry.titles) return entry.titles;
  const index = new Map<string, Array<{ file: RepoFile; artist: string }>>();
  for (const file of entry.files) {
    const meta = await getRepoMeta(file);
    const key = normalize(meta.title);
    if (!key) continue;
    const list = index.get(key);
    const candidate = { file, artist: meta.artist };
    if (list) list.push(candidate);
    else index.set(key, [candidate]);
  }
  entry.titles = index;
  return index;
};

/**
 * 取曲目文件的末段名称，树目录的文档地址解码后才是真实文件名
 * @param track - 当前歌曲
 * @returns 文件名
 */
const fileNameOf = (track: Track): string => lastSegment(decodeSegment(track.path ?? ""));

/**
 * 曲目在歌词库里可能对应的 ID 键，与桌面端一样取平台歌曲 ID
 * @param track - 当前歌曲
 * @returns 形如 `id:123456` 的键，非在线曲目返回空数组
 */
const trackIdKeys = (track: Track): string[] => {
  const keys = new Set<string>();
  if (track.source === "netease" || track.source === "qqmusic") {
    if (/^\d+$/.test(track.id)) keys.add(`id:${track.id}`);
    const extra = track.source === "qqmusic" ? track.extId : undefined;
    if (extra && /^\d+$/.test(extra)) keys.add(`id:${extra}`);
  }
  return [...keys];
};

/**
 * 曲目与歌词库同名文件的键，本地曲目按音频文件名匹配
 * @param track - 当前歌曲
 * @returns 形如 `name:晴天` 的键，文件名为空时返回 null
 */
const trackNameKey = (track: Track): string | null => {
  const base = normalize(stripExtension(fileNameOf(track)));
  return base ? `name:${base}` : null;
};

/**
 * 歌词库文件的文件名键
 * @param file - 歌词库文件
 * @returns 数字 id 键与同名键
 */
const repoKeysOf = (file: RepoFile): string[] => {
  const keys = new Set<string>();
  const fileId = file.name.match(FILE_ID)?.[1];
  if (fileId) keys.add(`id:${fileId}`);
  const base = normalize(stripExtension(file.name));
  if (base) keys.add(`name:${base}`);
  return [...keys];
};

/**
 * 读取候选文件里第一个非空文本
 * @param files - 已排序的歌词库文件
 * @returns 歌词文本，全部为空时返回 null
 */
const readFirstRepoFile = async (files: RepoFile[]): Promise<string | null> => {
  for (const file of files) {
    const text = await readStorageTextSafe(file.root, file.relativePath);
    if (text.trim()) return text;
  }
  return null;
};

/**
 * 按键从歌词库里挑出候选文件，按格式优先级读取首个非空文本
 * @param files - 已收集的歌词库文件
 * @param keys - 要匹配的索引键
 * @param order - 用户设置的格式优先级
 * @returns 命中的歌词文本，未命中返回 null
 */
const readRepoByKeys = async (
  files: RepoFile[],
  keys: readonly string[],
  order: readonly LyricFormat[],
): Promise<string | null> => {
  if (keys.length === 0) return null;
  const keySet = new Set(keys);
  const matched = files.filter((file) => repoKeysOf(file).some((key) => keySet.has(key)));
  return readFirstRepoFile(
    matched.sort(
      (left, right) => rankOfFormat(left.format, order) - rankOfFormat(right.format, order),
    ),
  );
};

/**
 * 在歌词库目录里查找歌词，先按歌曲 ID、再按同名文件，最后按头部元信息
 * @param track - 当前歌曲
 * @param order - 用户设置的格式优先级
 * @returns 命中的歌词文本，未命中返回 null
 */
const matchRepoLyric = async (
  track: Track,
  order: readonly LyricFormat[],
): Promise<string | null> => {
  const roots = readRepoRoots();
  if (roots.length === 0) return null;
  syncRepoRoots(roots);
  const entries = await Promise.all(roots.map(getRepoEntry));
  const files = entries.flatMap((entry) => entry.files);
  if (files.length === 0) return null;

  const idText = await readRepoByKeys(files, trackIdKeys(track), order);
  if (idText) return idText;

  const nameKey = trackNameKey(track);
  if (nameKey) {
    const nameText = await readRepoByKeys(files, [nameKey], order);
    if (nameText) return nameText;
  }

  const titleKey = normalize(track.title);
  if (!titleKey) return null;
  const artistKey = normalize(track.artists[0]?.name);
  const attempts = new Set<string>();
  for (let at = 0; at < roots.length; at++) {
    const index = await getRepoTitleIndex(entries[at]);
    const matched = index.get(titleKey);
    if (!matched) continue;
    const artistRank = (artist: string): number => {
      const value = normalize(artist);
      if (!artistKey || value === artistKey) return 0;
      return value && (artistKey.includes(value) || value.includes(artistKey)) ? 1 : 2;
    };
    const sorted = [...matched].sort(
      (left, right) =>
        artistRank(left.artist) - artistRank(right.artist) ||
        rankOfFormat(left.file.format, order) - rankOfFormat(right.file.format, order),
    );
    for (const { file } of sorted) {
      const key = `${file.root}|${file.relativePath}`;
      if (attempts.has(key)) continue;
      attempts.add(key);
      const text = await readStorageTextSafe(file.root, file.relativePath);
      if (text.trim()) return text;
    }
  }
  return null;
};

/**
 * 按格式偏好匹配本地歌词，先找同目录外挂歌词再查歌词库目录
 * @param track - 当前歌曲
 * @param order - 用户设置的格式顺序
 * @returns 歌词文本，无可用文件时为 null
 */
export const matchLocalLyric = async (
  track: Track,
  order: readonly LyricFormat[],
): Promise<string | null> => {
  const location = await lookupStorageLocation(track.id);
  const sidecar = location
    ? await findTreeSidecarFiles(location.root, location.relativePath)
    : (await findSidecarLyricFiles(track.path ?? "")).map((file): SidecarCandidate => ({
        kind: "native",
        path: file.path,
        format: file.format,
      }));
  const sidecarText = await readSidecarByFormat(sidecar, order);
  if (sidecarText) return sidecarText;
  return matchRepoLyric(track, order);
};
