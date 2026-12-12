import { PLATFORM_SHORT_NAME, type Platform } from "@shared/types/platform";
import { getPinyinInitials } from "@/utils/pinyin";

/** 常见插件音源 key 的默认别名，键统一小写 */
const SOURCE_ALIASES: Record<string, string> = {
  wy: "WY",
  tx: "TX",
  kw: "KW",
  kg: "KG",
  mg: "MG",
  qs: "QS",
  sd: "SD",
  joox: "JX",
  netease: "WY",
  qq: "QQ",
  qqmusic: "QM",
  kugou: "KG",
  kuwo: "KW",
  migu: "MG",
};

/** 别名来源，内置平台优先，其次音源 key，再次展示名 */
export interface AliasInput {
  /** 内置平台 */
  platform?: Platform;
  /** 插件音源的 source key */
  source?: string;
  /** 音源展示名，用于推导拼音首字母 */
  name?: string;
}

/**
 * 解析单个音源 tab 的别名
 * @param input - 平台、source key 与展示名
 * @returns 2–3 位大写字母别名，全部算不出时用 source key 或展示名截断兜底
 */
export const resolveAlias = ({ platform, source, name }: AliasInput): string => {
  if (platform) return PLATFORM_SHORT_NAME[platform];

  const key = source?.trim().toLowerCase();
  if (key && SOURCE_ALIASES[key]) return SOURCE_ALIASES[key];

  const displayName = name?.trim();
  if (displayName) {
    const initials = getPinyinInitials(displayName, 2);
    if (initials) return initials;
  }

  return (source ?? name ?? "?").trim().toUpperCase().slice(0, 3) || "?";
};

/**
 * 为同一组音源生成互不重复的别名，重名从第二个起追加序号
 * @param bases - 按展示顺序排列的基础别名
 * @returns 与输入等长的唯一别名，如 WY、WY2、WY3
 */
export const uniquifyAliases = (bases: readonly string[]): string[] => {
  const taken = new Set<string>();
  return bases.map((base) => {
    let alias = base;
    let index = 1;
    while (taken.has(alias)) {
      index++;
      alias = `${base}${index}`;
    }
    taken.add(alias);
    return alias;
  });
};
