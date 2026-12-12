/**
 * 酷狗接口常量与文本清洗
 *
 * 与 electron/main/apis/kugou/core/config.ts 对齐，但只保留标准版标识：
 * 原生插件不提供读取 cookie 的接口，概念版（lite）需要的 token/userid 拿不到
 */

/** 网关地址，带签名的接口都走这里 */
export const KG_GATEWAY_URL = "https://gateway.kugou.com";

/** 标准版客户端标识 */
export const KG_APPID = 1005;

/** 标准版客户端版本号 */
export const KG_CLIENTVER = 20489;

/** 单曲搜索主接口，返回带封面与音质分级的字段集 */
export const KG_MOBILE_CDN_URL = "http://mobilecdn.kugou.com/api/v3/search/song";

/** 单曲搜索兜底接口，字段更旧但可用性更好 */
export const KG_SEARCH_URL = "https://songsearch.kugou.com/song_search_v2";

/**
 * 设备标识
 *
 * 桌面版的 dfid 由 r_register_dev 返回的二进制响应注册，原生插件只能取字符串响应体，
 * 因此固定使用匿名占位值
 */
export const KG_DFID = "-";

/** 设备 GUID，取值只需稳定，与桌面版保持一致 */
export const KG_DEVICE_GUID = "splayer-next-kugou-device-mid";

/** HTML 实体反转义表 */
const ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&#039;": "'",
};

/**
 * 反转义酷狗返回文本里的 HTML 实体
 * @param text - 原始字符串
 * @returns 清洗后的字符串
 */
export const decodeName = (text: string | null | undefined): string => {
  if (!text) return "";
  return text.replace(
    /&nbsp;|&amp;|&lt;|&gt;|&quot;|&apos;|&#039;/g,
    (key) => ENTITY_MAP[key] ?? key,
  );
};

/**
 * 把 http 地址升级为 https，避免 WebView 混合内容拦截
 * @param url - 原始地址
 * @returns 安全地址
 */
export const secureUrl = (url: string | undefined): string =>
  url?.replace(/^http:\/\//, "https://") ?? "";

/**
 * 填充封面模板的尺寸占位符
 * @param url - 封面模板地址
 * @param size - 目标尺寸
 * @returns 最终的 https 地址，模板为空时返回 undefined
 */
export const fillCover = (url: string | undefined, size = 300): string | undefined => {
  if (!url) return undefined;
  return secureUrl(url.replace(/\{size\}/g, String(size)));
};

/**
 * 拼接歌手名
 * @param singers - 歌手数组
 * @param join - 连接符
 * @returns `A / B` 形式的歌手名
 */
export const formatSingerName = (
  singers: Array<{ name?: string }> | undefined,
  join = " / ",
): string => {
  if (!singers?.length) return "";
  return singers
    .map((item) => item.name)
    .filter((item): item is string => !!item)
    .map(decodeName)
    .join(join);
};

/**
 * 清洗搜索接口把多个歌手用顿号、逗号、分号连起来的名字
 * @param name - 原始歌手名
 * @returns 统一用 ` / ` 连接的歌手名
 */
export const formatMobileArtist = (name: string | undefined): string => {
  if (!name) return "";
  return decodeName(name)
    .split(/、|,|;|\//)
    .map((item) => item.trim())
    .filter(Boolean)
    .join(" / ");
};
