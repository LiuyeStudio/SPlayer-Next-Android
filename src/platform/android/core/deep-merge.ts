/**
 * 创建无原型对象，防止 JSON 原型污染
 * @returns 无原型对象
 */
const createPlainObject = (): Record<string, unknown> =>
  Object.create(null) as Record<string, unknown>;

/**
 * 深度合并配置
 *
 * 与桌面 `electron/main/store/utils.ts` 保持同一语义：defaults 为基底，
 * stored 覆盖同名字段，defaults 缺失的字段原样保留，数组整体替换
 * @param defaults - 基底对象
 * @param stored - 已存储对象
 * @returns 合并结果
 */
export const deepMerge = <T>(defaults: T, stored: unknown): T => {
  if (
    typeof defaults !== "object" ||
    defaults === null ||
    typeof stored !== "object" ||
    stored === null ||
    Array.isArray(defaults)
  ) {
    return (stored ?? defaults) as T;
  }
  const result = Object.assign(createPlainObject(), defaults) as Record<string, unknown>;
  const source = stored as Record<string, unknown>;
  const base = defaults as Record<string, unknown>;
  for (const key of Object.keys(base)) {
    result[key] = deepMerge(base[key], source[key]);
  }
  for (const key of Object.keys(source)) {
    if (!(key in result)) result[key] = source[key];
  }
  return result as T;
};
