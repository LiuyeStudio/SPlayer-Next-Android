/** 歌词行，时间单位毫秒 */
export interface StreamingLyricLine {
  /** 该行开始时间，毫秒 */
  start: number;
  /** 该行文本 */
  text: string;
}

/**
 * 格式化 LRC 时间标签
 * @param ms - 毫秒时间
 * @returns `[mm:ss.SSS]` 形式的时间标签
 */
const formatTimestamp = (ms: number): string => {
  const total = Math.max(0, Math.round(ms));
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  return `[${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(
    millis,
  ).padStart(3, "0")}]`;
};

/**
 * 把服务端歌词转换成 LRC 文本
 * @param lines - 服务端歌词行
 * @param synced - 是否为逐行时间轴歌词
 * @param offset - 时间轴整体偏移，毫秒
 * @returns 原始歌词文本，可在渲染层直接解析
 */
export const toStreamingLyrics = (
  lines: StreamingLyricLine[],
  synced: boolean,
  offset = 0,
): string => {
  if (!synced || !lines.length) return lines.map((line) => line.text).join("\n");
  return lines
    .map((line) => `${formatTimestamp(Math.max(0, line.start - offset))}${line.text}`)
    .join("\n");
};
