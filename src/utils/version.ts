/** 拆出的版本段与预发布标记 */
interface VersionParts {
  /** 数字段，缺失段按 0 处理 */
  numbers: number[];
  /** 是否带 -beta 之类的预发布后缀 */
  prerelease: boolean;
}

/**
 * 拆分版本号
 * @param version - 版本号，可带 v 前缀与预发布后缀
 * @returns 数字段与预发布标记
 */
const parseVersion = (version: string): VersionParts => {
  const segments = version.trim().replace(/^v/i, "").split("-");
  const numbers = segments[0]
    .split(".")
    .map((part) => Number.parseInt(part, 10))
    .map((value) => (Number.isNaN(value) ? 0 : value));
  return { numbers, prerelease: segments.length > 1 };
};

/**
 * 按 semver 逐段比较版本号
 *
 * 只比较数字段，预发布视为低于同名正式版
 * @param a - 待比较版本号
 * @param b - 对照版本号
 * @returns 大于 0 表示 a 更新，等于 0 表示同一版本，小于 0 表示 a 更旧
 */
export const compareVersion = (a: string, b: string): number => {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.numbers.length, right.numbers.length);
  for (let i = 0; i < length; i++) {
    const diff = (left.numbers[i] ?? 0) - (right.numbers[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (left.prerelease === right.prerelease) return 0;
  return left.prerelease ? -1 : 1;
};
