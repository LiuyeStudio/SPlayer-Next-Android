/** 拼音首字母边界字，按 zh 排序对应 A–Z 中 23 个声母（pinyin 无 I/U/V 声母） */
const PINYIN_BOUNDARIES = "阿八擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝";

/** 与边界字一一对应的声母字母 */
const PINYIN_LETTERS = "ABCDEFGHJKLMNOPQRSTWXYZ";

/** 汉字范围 */
const HAN_PATTERN = /\p{Script=Han}/u;

/** 参与英文单词首字母的字符 */
const WORD_CHAR_PATTERN = /[A-Za-z0-9]/;

/** 英文单词切分：连续大写、驼峰词与纯小写/数字词各算一个 */
const WORD_CHUNK_PATTERN = /[A-Z]+(?![a-z])|[A-Z][a-z0-9]*|[a-z0-9]+/g;

/**
 * 取单个汉字在 zh 排序下的拼音首字母
 * @param char - 单个汉字
 * @returns 大写声母，落在边界范围外时返回空串
 */
const hanInitial = (char: string): string => {
  for (let i = PINYIN_LETTERS.length - 1; i >= 0; i--) {
    if (char.localeCompare(PINYIN_BOUNDARIES[i], "zh-Hans-CN") >= 0) {
      return PINYIN_LETTERS[i];
    }
  }
  return "";
};

/**
 * 把展示名拆成按出现顺序排列的单元：汉字逐字成单元，英文单词整词成单元
 * @param name - 音源展示名
 * @returns 单元列表，用于逐个取首字母
 */
const splitUnits = (name: string): string[] => {
  const units: string[] = [];
  let word = "";

  const flushWord = (): void => {
    if (!word) return;
    units.push(...(word.match(WORD_CHUNK_PATTERN) ?? []));
    word = "";
  };

  for (const char of Array.from(name)) {
    if (HAN_PATTERN.test(char)) {
      flushWord();
      units.push(char);
    } else if (WORD_CHAR_PATTERN.test(char)) {
      word += char;
    } else {
      flushWord();
    }
  }
  flushWord();
  return units;
};

/**
 * 取展示名前若干位的拼音首字母，英文按单词首字母（驼峰词会拆开）
 * @param name - 音源展示名
 * @param count - 需要的位数，默认两位
 * @returns 大写字母串；算不出首字母的字符会被跳过，因此可能短于 count
 */
export const getPinyinInitials = (name: string, count = 2): string => {
  const units = splitUnits(name);
  const initials: string[] = [];

  for (const unit of units) {
    // 纯数字段（版本号等）不提供首字母，避免出现 "V3" 这类别名
    const initial = HAN_PATTERN.test(unit)
      ? hanInitial(unit)
      : /^\d/.test(unit)
        ? ""
        : (unit[0]?.toUpperCase() ?? "");
    if (initial) initials.push(initial);
    if (initials.length >= count) return initials.join("");
  }

  // 整名只有一个英文单词时（如 qqmusic）补足后续字母，避免只剩一位
  if (initials.length < count && units.length === 1 && /^[A-Za-z]/.test(units[0])) {
    const padded = units[0]
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase()
      .slice(0, count);
    if (padded.length > initials.length) return padded;
  }
  return initials.join("");
};
