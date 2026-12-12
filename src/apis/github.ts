/**
 * GitHub 仓库相关接口
 */

import { compareVersion } from "@/utils/version";

/** 贡献者信息 */
export interface Contributor {
  /** 用户名 */
  login: string;
  /** 主页地址 */
  htmlUrl: string;
  /** 头像地址 */
  avatar: string;
}

/* 仓库标识：贡献者取自当前发布的 Android 仓库 */
const repoSlug = "LiuyeStudio/SPlayer-Next-Android";

/** 检查更新的超时时间，移动网络下 GitHub 可能长时间不响应 */
const CONNECT_TIMEOUT_MS = 8000;

/** 最新发布版本 */
export interface LatestRelease {
  /** 去掉 v 前缀的版本号 */
  version: string;
  /** 发布页地址，供用户查看更新说明 */
  url: string;
}

/**
 * 从仓库地址解析 GitHub 的 owner/name 标识
 * @param repoUrl - 仓库地址
 * @returns API 路径使用的标识，无法解析时为空串
 */
const toRepoSlug = (repoUrl: string): string =>
  /github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(repoUrl)?.slice(1).join("/") ?? "";

/** 发布响应中会用到的字段 */
interface ReleasePayload {
  /** 标签名，带 v 前缀 */
  tag_name?: string;
  /** 发布页地址 */
  html_url?: string;
}

/**
 * 请求 GitHub 发布接口
 * @param url - 接口地址
 * @returns 解析后的响应体，网络失败或响应非 2xx 时为 null
 */
const requestRelease = async <T>(url: string): Promise<T | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * 把发布响应转换为版本信息
 * @param release - 发布响应
 * @param fallbackUrl - 缺少发布页地址时的兜底地址
 * @returns 版本信息，没有标签名时为 null
 */
const toLatestRelease = (release: ReleasePayload, fallbackUrl: string): LatestRelease | null => {
  const version = (release.tag_name ?? "").replace(/^v/i, "");
  return version ? { version, url: release.html_url ?? fallbackUrl } : null;
};

/**
 * 获取仓库贡献者列表
 * @returns 贡献者数组
 */
export const getContributors = async (): Promise<Contributor[]> => {
  const res = await fetch(
    `https://api.github.com/repos/${repoSlug}/contributors?per_page=100&anon=true`,
  );
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item.type !== "Bot" && item.login !== "type-bot")
    .map((item) => ({
      login: item.login ?? item.name ?? "anonymous",
      htmlUrl: item.html_url ?? "",
      avatar: item.avatar_url ?? "",
    }));
};

/**
 * 获取仓库最新的发布版本
 *
 * Android 没有主进程更新服务，只能直接比对 GitHub Releases；
 * 正式版在本仓库以草稿创建，`releases/latest` 取不到时退到发布列表按版本号挑最高
 * @param repoUrl - 仓库地址
 * @returns 最新版本信息，网络失败或没有发布时为 null
 */
export const getLatestRelease = async (repoUrl: string): Promise<LatestRelease | null> => {
  const slug = toRepoSlug(repoUrl);
  if (!slug) return null;
  const releasesUrl = `${repoUrl}/releases`;
  const latest = await requestRelease<ReleasePayload>(
    `https://api.github.com/repos/${slug}/releases/latest`,
  );
  const single = latest ? toLatestRelease(latest, releasesUrl) : null;
  if (single) return single;
  const list = await requestRelease<ReleasePayload[]>(
    `https://api.github.com/repos/${slug}/releases?per_page=20`,
  );
  if (!Array.isArray(list)) return null;
  let best: LatestRelease | null = null;
  for (const item of list) {
    const release = toLatestRelease(item, releasesUrl);
    if (release && (!best || compareVersion(release.version, best.version) > 0)) best = release;
  }
  return best;
};
