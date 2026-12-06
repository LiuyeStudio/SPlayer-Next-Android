/** 封面页歌词预览相对设置字号的倍率，48 时正好取到上限 */
const PREVIEW_FONT_SCALE = 0.46;
/** 设置值非法时的预览兜底字号（px） */
const PREVIEW_FONT_FALLBACK_PX = 18;

/** 封面页歌词预览的字号下限（px），再小就看不清 */
export const PREVIEW_FONT_MIN_PX = 15;
/** 封面页歌词预览的字号上限（px），比全屏歌词页小一档，长句才有换行余地 */
export const PREVIEW_FONT_MAX_PX = 22;
/** 窄屏全屏歌词的字号下限（px） */
export const FULL_SCREEN_FONT_MIN_PX = 20;
/** 窄屏全屏歌词的字号上限（vw），按视口宽度放大，与预览页对调后比预览页大一档 */
export const FULL_SCREEN_FONT_MAX_VW = 7;

/**
 * 按用户设置字号换算封面页歌词预览字号
 * 与全屏歌词共用 lyric.fontSize，但取更小的倍率并收敛，保证同一设置下预览页始终小于全屏页
 * @param settingSize - 设置中的歌词字号
 * @returns 收敛到预览范围并取整的字号（px）
 */
export const resolvePreviewFontSize = (settingSize: number): number => {
  const size = Number(settingSize);
  if (!Number.isFinite(size) || size <= 0) return PREVIEW_FONT_FALLBACK_PX;
  const scaled = Math.round(size * PREVIEW_FONT_SCALE);
  return Math.min(PREVIEW_FONT_MAX_PX, Math.max(PREVIEW_FONT_MIN_PX, scaled));
};

/**
 * 生成窄屏全屏歌词的字号表达式，按视口宽度收敛避免长句折行过多
 * @param base - 已按自适应设置换算的基准字号（CSS 长度）
 * @returns 收敛在视口范围内的 clamp 表达式
 */
export const buildCompactFontSizeCss = (base: string): string =>
  `clamp(${FULL_SCREEN_FONT_MIN_PX}px, ${base}, ${FULL_SCREEN_FONT_MAX_VW}vw)`;
