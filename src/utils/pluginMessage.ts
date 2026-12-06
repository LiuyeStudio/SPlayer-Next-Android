/** 推测性措辞：尾句命中这些词时只保留前面的事实描述 */
const SPECULATION_WORDS = [
  "可能是",
  "可能",
  "也许",
  "或许",
  "估计",
  "大概",
  "多半",
  "恐怕",
  "建议",
  "重试",
  "再试",
  "稍后",
  "稍等",
];

/** 分句标点，保留分隔符以便按原文拼回 */
const CLAUSE_SEPARATORS = /([，,；;。\n])/;

/** Electron 主进程抛错时附加的 IPC 前缀 */
const IPC_PREFIX = /^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/;

/**
 * 读取异常上的可读文案
 * @param error - 任意异常，含跨进程序列化后的普通对象
 * @returns 可展示的原始文案
 */
const messageOf = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message === "string") return message;
  return String(error ?? "");
};

/**
 * 剥掉插件错误文案里的推测性尾句
 * @param message - 插件返回的原始错误文案
 * @returns 只保留事实描述的文案，推测与安抚性尾句被截断
 */
export const stripSpeculation = (message: string): string => {
  const text = message.trim();
  if (!text) return "";

  const parts = text.split(CLAUSE_SEPARATORS);
  let result = parts[0];
  for (let index = 1; index < parts.length; index += 2) {
    const clause = parts[index + 1] ?? "";
    if (SPECULATION_WORDS.some((word) => clause.includes(word))) break;
    result += parts[index] + clause;
  }
  return result.trim();
};

/**
 * 把插件抛出的异常整理成可直接展示的文案
 * @param error - 捕获到的任意异常
 * @returns 去掉 IPC 前缀与推测性尾句后的文案
 */
export const pluginErrorText = (error: unknown): string =>
  stripSpeculation(messageOf(error).replace(IPC_PREFIX, ""));

/**
 * 把毫秒耗时格式化成简短展示文案
 * @param ms - 耗时毫秒数
 * @returns 不足 1 秒为 `320ms`，否则为 `1.2s`
 */
export const formatElapsed = (ms: number): string => {
  const rounded = Math.round(Math.max(0, ms));
  return rounded < 1000 ? `${rounded}ms` : `${(rounded / 1000).toFixed(1)}s`;
};
