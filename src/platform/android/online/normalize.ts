/**
 * 网易云媒体地址归一化
 *
 * 接口返回的图片与音频地址大量是 http 明文，而应用页面跑在 https://localhost，
 * WebView 会把 http 图片当混合内容直接拦掉，表现为封面与头像空白
 * 网易云 CDN 同时支持 https，因此统一把协议升到 https
 */

/** 需要升级协议的网易云域名后缀 */
const MEDIA_HOST_SUFFIXES = [".music.126.net", ".126.net", ".127.net"] as const;

/** 递归深度上限，避免异常数据导致栈溢出 */
const MAX_DEPTH = 8;

/**
 * 判断字符串是否为需要升级的网易云 http 地址
 * @param value - 待判断的字符串
 * @returns 是否需要升级为 https
 */
const needsUpgrade = (value: string): boolean => {
  if (!value.startsWith("http://")) {
    return false;
  }
  let host: string;
  try {
    host = new URL(value).hostname.toLowerCase();
  } catch {
    return false;
  }
  return MEDIA_HOST_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
};

/**
 * 把 http 地址升级为 https，其它内容原样返回
 * @param value - 原始地址
 * @returns 升级后的地址
 */
export const upgradeMediaUrl = (value: string): string =>
  needsUpgrade(value) ? `https://${value.slice("http://".length)}` : value;

/**
 * 深度递归升级响应体里的媒体地址
 *
 * 只新建对象与数组，不修改入参
 * @param value - 任意响应数据
 * @param depth - 当前递归深度
 * @returns 升级后的数据
 */
export const upgradeMediaUrls = <T>(value: T, depth = 0): T => {
  if (depth > MAX_DEPTH) {
    return value;
  }
  if (typeof value === "string") {
    return upgradeMediaUrl(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => upgradeMediaUrls(item, depth + 1)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(source)) {
      result[key] = upgradeMediaUrls(item, depth + 1);
    }
    return result as unknown as T;
  }
  return value;
};
