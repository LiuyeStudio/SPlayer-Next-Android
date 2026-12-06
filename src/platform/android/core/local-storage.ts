/**
 * 读取 localStorage 中的 JSON
 *
 * WebView 的 localStorage 是同步 API，解析失败说明历史数据已损坏，
 * 此时返回 null 让调用方回落到默认值
 * @param key - 存储键
 * @returns 解析后的内容，不存在或损坏时为 null
 */
export const readJsonStorage = <T>(key: string): T | null => {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    console.warn(`[android] 解析本地存储 ${key} 失败`, error);
    return null;
  }
};

/**
 * 写入 JSON 到 localStorage，配额溢出时仅告警
 * @param key - 存储键
 * @param value - 可序列化内容
 */
export const writeJsonStorage = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`[android] 写入本地存储 ${key} 失败`, error);
  }
};

/**
 * 删除 localStorage 中的键
 * @param key - 存储键
 */
export const removeStorage = (key: string): void => {
  localStorage.removeItem(key);
};
