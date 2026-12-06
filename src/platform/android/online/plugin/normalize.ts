/**
 * 插件返回地址的归一化
 *
 * 应用页面跑在 https://localhost，WebView 会把 http 封面当混合内容直接拦掉，
 * 表现为列表与播放器封面空白；插件给出的封面域名不可预知，只能统一升到 https
 */

/**
 * 把 http 封面地址升级为 https
 * @param value - 插件返回的封面地址
 * @returns 升级后的地址，非 http 地址原样返回
 */
export const normalizeCoverUrl = (value?: string): string | undefined =>
  value?.startsWith("http://") ? `https://${value.slice("http://".length)}` : value;
