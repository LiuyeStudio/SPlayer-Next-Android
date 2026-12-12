/**
 * 跨平台取址标识的规范化
 *
 * 各平台自己的 id 写法不同（酷我用 MUSIC_ 前缀、咪咕分 songId 与 copyrightId），
 * 搜索、取址、插件回退三处都要用到同一份规则，故集中在这里
 */

/**
 * 去掉酷我 rid 的 MUSIC_ 前缀
 * @param value - 形如 MUSIC_118990 或 118990 的标识
 * @returns 纯数字 rid，非酷我形式时原样返回（去空白后）
 */
export const kwRidOf = (value: string): string => value.trim().replace(/^MUSIC_/i, "");

/**
 * 拼出酷我接口与脚本都认的 musicrid
 * @param value - 纯数字 rid 或已带前缀的 musicrid
 * @returns 形如 MUSIC_118990 的标识，空值返回空串
 */
export const kwMusicRidOf = (value: string): string => {
  const rid = kwRidOf(value);
  return rid ? `MUSIC_${rid}` : "";
};
