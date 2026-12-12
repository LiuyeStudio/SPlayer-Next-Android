/**
 * GitHub 下载加速地址拼接
 *
 * 加速服务以「前缀 + 原始地址」的方式转发，形如
 * `https://ghfast.top/https://github.com/owner/repo/releases/download/...`，
 * 所以前缀只需要归一化成带尾部斜杠的字符串，原始地址保持不动
 */

/**
 * 归一化单条加速地址
 * @param mirror - 用户填写的地址
 * @returns 带尾部斜杠的前缀，不是 http(s) 地址时为空串
 */
export const normalizeMirror = (mirror: string): string => {
  const value = mirror.trim();
  if (!/^https?:\/\//i.test(value)) return "";
  return value.endsWith("/") ? value : `${value}/`;
};

/**
 * 按加速地址顺序拼出候选地址，原始地址始终保留在末尾兜底
 * @param url - GitHub 原始地址
 * @param mirrors - 加速地址前缀列表，顺序即优先级
 * @param directFirst - 原始地址是否优先，检查更新时直连更快
 * @returns 去重后的候选地址列表
 */
export const buildMirrorUrls = (url: string, mirrors: string[], directFirst = false): string[] => {
  const forwarded = mirrors
    .map(normalizeMirror)
    .filter(Boolean)
    .map((prefix) => `${prefix}${url}`);
  return [...new Set(directFirst ? [url, ...forwarded] : [...forwarded, url])];
};
