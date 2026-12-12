<script setup lang="ts">
import type { LyricLine } from "lyric-kit";

import { DEFAULTS, type LyricAlignment, type SpringParams, LyricRenderer } from "lyric-dom";
import "lyric-dom/renderer.css";

import { filterInterludeLines, isInterludeLine } from "@/utils/lyric/interlude";

/** 渲染引擎为滚动预滚把行开始时间提前的时长，判定间奏空白时要扣掉 */
const PREROLL_ADVANCE_MS = 600;

/** 渲染引擎在间奏结束前预留的收尾时间 */
const INTERLUDE_TAIL_MS = 250;

/** 判定余量，引擎要求空白严格长于阈值 */
const INTERLUDE_GAP_MARGIN_MS = 50;

/** 间奏阈值的下限，过短的空白不做等待动画 */
const MIN_INTERLUDE_GAP_FLOOR_MS = 900;

const props = withDefaults(
  defineProps<{
    /** 歌词行数据数组 */
    lyricLines: LyricLine[];
    /** 是否正在播放 */
    playing?: boolean;
    /**
     * 激活行在容器中的对齐位置
     * @range 0 ~ 1（0 = 顶部，1 = 底部）
     * @default 0.35
     */
    alignPosition?: number;
    /** 歌词水平对齐方式，auto 按声部自动布局 */
    alignment?: LyricAlignment;
    /**
     * 逐字掩码渐变宽度比例（相对于文字高度）
     * @range 0 ~ 1（0 = 硬切，1 = 全字高渐变）
     * @default 0.5
     */
    wordFadeWidth?: number;
    /** 弹簧物理参数（mass / damping / stiffness / soft） */
    springConfig?: Partial<SpringParams>;
    /**
     * 用户滚动后自动回弹到激活行的延迟时间
     * @unit 毫秒
     * @default 5000
     */
    scrollResetDelay?: number;
    /**
     * 触发间奏圆点动画的最小间隔时长
     *
     * 缺省时按歌词里的间奏跨度自动推导，显式传入则以其为准
     * @unit 毫秒
     */
    minInterludeGap?: number;
    /**
     * 间奏圆点呼吸动画的目标周期
     * @unit 毫秒
     * @default 1500
     */
    breatheCycleTarget?: number;
    /**
     * 非激活行的基础透明度
     * @range 0 ~ 1（0 = 完全透明，1 = 不透明）
     * @default 0.2
     */
    inactiveAlpha?: number;
    /**
     * 是否隐藏已播放行
     * @default false
     */
    hidePassedLines?: boolean;
    /**
     * 是否启用逐行模糊效果
     * @default false
     */
    enableBlur?: boolean;
    /**
     * 是否启用逐字高亮效果
     * @default true
     */
    enableWordHighlight?: boolean;
    /**
     * 是否启用逐字上浮动画
     * @default false
     */
    enableFloatAnimation?: boolean;
    /**
     * 是否启用强调效果（缩放 + 辉光 + 正弦浮动）
     * @default false
     */
    enableEmphasizeEffect?: boolean;
    /**
     * 触发长音节强调的最小持续时间（毫秒）
     * @default 1000
     */
    emphasizeMinDuration?: number;
    /**
     * 是否启用歌词行缩放效果
     * @default true
     */
    enableScale?: boolean;
    /** 是否显示翻译歌词 @default true */
    showTranslation?: boolean;
    /** 是否显示逐行音译 @default true */
    showRomanization?: boolean;
    /** 是否显示逐词音译 @default true */
    showWordRomanization?: boolean;
    /** 是否显示词内注音 @default false */
    showRuby?: boolean;
    /** 是否始终将背景行置于主行下方 @default false */
    bgAlwaysBelow?: boolean;
    /** 是否对超长行做平衡换行 @default true */
    enableBalancedWrap?: boolean;
    /** 是否启用滚动预滚优化 @default true */
    enableScrollPreroll?: boolean;
    /** 挂载时的初始播放时间（毫秒）@default 0 */
    initialTime?: number;
  }>(),
  {
    playing: false,
    alignPosition: DEFAULTS.alignPosition,
    alignment: DEFAULTS.alignment,
    wordFadeWidth: DEFAULTS.wordFadeWidth,
    scrollResetDelay: DEFAULTS.scrollResetDelay,
    breatheCycleTarget: DEFAULTS.breatheCycleTarget,
    inactiveAlpha: DEFAULTS.inactiveAlpha,
    hidePassedLines: DEFAULTS.hidePassedLines,
    enableBlur: DEFAULTS.enableBlur,
    enableWordHighlight: DEFAULTS.enableWordHighlight,
    enableFloatAnimation: DEFAULTS.enableFloatAnimation,
    enableEmphasizeEffect: DEFAULTS.enableEmphasizeEffect,
    emphasizeMinDuration: DEFAULTS.emphasizeMinDuration,
    enableScale: DEFAULTS.enableScale,
    showTranslation: true,
    showRomanization: true,
    showWordRomanization: true,
    showRuby: DEFAULTS.showRuby,
    bgAlwaysBelow: DEFAULTS.bgAlwaysBelow,
    enableBalancedWrap: DEFAULTS.enableBalancedWrap,
    enableScrollPreroll: DEFAULTS.enableScrollPreroll,
    initialTime: 0,
  },
);

interface Emits {
  /** 用户点击歌词行时触发，参数为该行起始时间（毫秒），用于跳转播放进度 */
  (e: "seek", timeMs: number): void;
  /** 首次布局与逐字测量完成 */
  (e: "ready"): void;
}

const emit = defineEmits<Emits>();

const containerRef = ref<HTMLElement>();
const bottomLineEl = ref<HTMLElement>();
let renderer: LyricRenderer | null = null;
/** 冻结状态标志 */
let isFrozen = false;
/** 冻结期间收到的待应用歌词（父容器 display:none 时无法测量，需延迟） */
let pendingLyrics: LyricLine[] | null = null;

/**
 * 交给渲染引擎的歌词
 *
 * 间奏空行会被剥离，引擎才会把间奏识别成相邻行之间的空白并使用内置的呼吸点
 */
const engineLines = computed(() => filterInterludeLines(props.lyricLines));

/**
 * 实际生效的间奏阈值
 *
 * 引擎只按相邻行之间的空白判定间奏，固定的 4000ms 会漏掉常见的 2~4s 间奏；
 * 空白长度还受滚动预滚和收尾时间削减，因此按最短的间奏行反推阈值
 * @returns 以毫秒为单位的阈值
 */
const interludeGapThreshold = computed(() => {
  if (props.minInterludeGap != null) return props.minInterludeGap;

  const spans = props.lyricLines
    .filter(isInterludeLine)
    .map((line) => line.endTime - line.startTime);
  if (spans.length === 0) return DEFAULTS.minInterludeGap;

  const preroll = props.enableScrollPreroll ? PREROLL_ADVANCE_MS : 0;
  const shortest = Math.min(...spans) - preroll - INTERLUDE_TAIL_MS - INTERLUDE_GAP_MARGIN_MS;

  return Math.min(DEFAULTS.minInterludeGap, Math.max(MIN_INTERLUDE_GAP_FLOOR_MS, shortest));
});

/**
 * 推送当前播放时间，驱动歌词滚动与逐字高亮
 * @param time - 当前播放时间（毫秒）
 * @param _isSeeking - 是否处于跳转状态
 */
const setCurrentTime = (time: number, _isSeeking = false) => {
  renderer?.setCurrentTime(time);
};

const freeze = () => {
  isFrozen = true;
  renderer?.freeze();
};

const resume = () => {
  isFrozen = false;
  // 应用冻结期间缓冲的歌词变更
  if (pendingLyrics) {
    renderer?.setLyrics(pendingLyrics);
    pendingLyrics = null;
  }
  renderer?.resume();
};

defineExpose({ setCurrentTime, freeze, resume });

const handleLineClick = (timeMs: number) => {
  emit("seek", timeMs);
};

/** 引擎内部的纵向位置弹簧，只取拖动期间落位需要的最小接口 */
interface DragSpring {
  getTargetPosition(): number;
  setPosition(position: number): void;
}

/** 引擎内部需要跟随拖动直接落位的弹簧集合 */
interface DragSpringGroup {
  positionSprings: DragSpring[];
  bottomLineSpring: DragSpring;
}

/**
 * 把纵向位置弹簧直接落到目标位置
 *
 * 引擎在触摸拖动时走的是弹簧缓动（每个 touchmove 只更新目标位置），位移永远追不上手指，
 * 松手后还要继续收敛；直接落位后拖动与手指 1:1 跟随、松手即停，自动滚动的缓动不受影响
 */
const settleDragSprings = (): void => {
  const engine = renderer as unknown as DragSpringGroup | null;
  if (!engine) return;
  for (const spring of engine.positionSprings) spring.setPosition(spring.getTargetPosition());
  const bottomSpring = engine.bottomLineSpring;
  bottomSpring.setPosition(bottomSpring.getTargetPosition());
};

/**
 * 触摸拖动期间逐帧落位
 *
 * 引擎的 touchmove 监听在构造时先注册，本监听在同一元素上后执行，此时目标位置已按本次位移更新
 */
const handleDragFrame = (): void => {
  settleDragSprings();
};

onMounted(async () => {
  if (!containerRef.value) return;
  const { lyricLines: _lyricLines, initialTime: _initialTime, ...config } = props;
  renderer = new LyricRenderer(containerRef.value, {
    ...config,
    minInterludeGap: interludeGapThreshold.value,
    springConfig: props.springConfig ?? {},
    onLineClick: handleLineClick,
  });
  containerRef.value.addEventListener("touchmove", handleDragFrame, { passive: true });
  if (props.initialTime > 0) {
    renderer.setCurrentTime(props.initialTime);
  }
  if (engineLines.value.length > 0) {
    renderer.setLyrics(engineLines.value);
  }
  bottomLineEl.value = renderer.getBottomLineElement();
  const current = renderer;
  await nextTick();
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  if (renderer === current) emit("ready");
});

onUnmounted(() => {
  containerRef.value?.removeEventListener("touchmove", handleDragFrame);
  renderer?.dispose();
  renderer = null;
});

/**
 * 推送歌词到渲染引擎，冻结期间先缓存，等容器重新可见后再应用
 * @param lines - 待应用的歌词，默认取当前剥离间奏后的歌词
 */
const updateLyrics = (lines: LyricLine[] = engineLines.value): void => {
  if (isFrozen) {
    pendingLyrics = lines;
  } else {
    renderer?.setLyrics(lines);
  }
};

watch(engineLines, (lines) => {
  renderer?.setConfig({ minInterludeGap: interludeGapThreshold.value });
  updateLyrics(lines);
});

watch(
  () => props.playing,
  (v) => renderer?.setPlaying(v),
);

watch(
  () => props.alignPosition,
  (v) => renderer?.setConfig({ alignPosition: v }),
);

watch(
  () => props.wordFadeWidth,
  (v) => renderer?.setConfig({ wordFadeWidth: v }),
);

watch(
  () => props.alignment,
  (v) => renderer?.setConfig({ alignment: v }),
);

watch(
  () => props.springConfig,
  (v) => {
    if (v) renderer?.setConfig({ springConfig: v });
  },
  { deep: true },
);

watch(
  () => props.scrollResetDelay,
  (v) => renderer?.setConfig({ scrollResetDelay: v }),
);

watch(
  () => props.minInterludeGap,
  () => renderer?.setConfig({ minInterludeGap: interludeGapThreshold.value }),
);

watch(
  () => props.breatheCycleTarget,
  (v) => renderer?.setConfig({ breatheCycleTarget: v }),
);

watch(
  () => props.inactiveAlpha,
  (v) => renderer?.setConfig({ inactiveAlpha: v }),
);

watch(
  () => props.hidePassedLines,
  (v) => renderer?.setConfig({ hidePassedLines: v }),
);

watch(
  () => props.enableBlur,
  (v) => renderer?.setConfig({ enableBlur: v }),
);

watch(
  () => props.enableWordHighlight,
  (v) => renderer?.setConfig({ enableWordHighlight: v }),
);

watch(
  () => props.enableScale,
  (v) => renderer?.setConfig({ enableScale: v }),
);

watch(
  () => props.enableFloatAnimation,
  (v) => renderer?.setConfig({ enableFloatAnimation: v }),
);

watch(
  () => props.enableEmphasizeEffect,
  (v) => renderer?.setConfig({ enableEmphasizeEffect: v }),
);

watch(
  () => props.emphasizeMinDuration,
  (v) => renderer?.setConfig({ emphasizeMinDuration: v }),
);

watch(
  () => props.showTranslation,
  (v) => renderer?.setConfig({ showTranslation: v }),
);

watch(
  () => props.showRomanization,
  (v) => renderer?.setConfig({ showRomanization: v }),
);

watch(
  () => props.showWordRomanization,
  (v) => renderer?.setConfig({ showWordRomanization: v }),
);

watch(
  () => props.showRuby,
  (v) => renderer?.setConfig({ showRuby: v }),
);

watch(
  () => props.bgAlwaysBelow,
  (v) => renderer?.setConfig({ bgAlwaysBelow: v }),
);

watch(
  () => props.enableBalancedWrap,
  (v) => renderer?.setConfig({ enableBalancedWrap: v }),
);

watch(
  () => props.enableScrollPreroll,
  (v) => renderer?.setConfig({ enableScrollPreroll: v }),
);
</script>

<template>
  <div ref="containerRef">
    <Teleport v-if="bottomLineEl" :to="bottomLineEl">
      <slot name="bottom">
        <LyricCredit />
      </slot>
    </Teleport>
  </div>
</template>
