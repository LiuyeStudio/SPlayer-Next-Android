<script setup lang="ts">
/**
 * 全屏播放页的横向翻页容器
 * 页面顺序固定为 [封面页, 歌词页]，初始停在封面页，因此手指向左滑动即切到歌词页
 */
const props = withDefaults(
  defineProps<{
    /** 当前页索引，0 为封面页，1 为歌词页 */
    index: number;
    /** 是否允许翻页；歌词区收起时锁在封面页，避免划到已经空掉的歌词页 */
    canFlip?: boolean;
  }>(),
  { canFlip: true },
);

const emit = defineEmits<{
  /** 手势结算后请求切换到目标页 */
  "update:index": [value: number];
}>();

/** 页数，固定为封面页 + 歌词页 */
const PAGE_COUNT = 2;
/** 允许翻页的最小横向位移占容器宽度的比例 */
const FLIP_RATIO = 0.25;
/** 允许翻页的最小横向速度（px/ms） */
const FLIP_VELOCITY = 0.35;
/** 横向位移相对纵向位移的倍数，超过才接管手势 */
const AXIS_RATIO = 1.2;
/** 判定轴向所需的最小位移（px），用于过滤手抖与点击 */
const AXIS_MIN_DISTANCE = 8;
/** 连续满足横向主导的移动次数，达到后才接管手势，避免起手抖动把竖向拖动误判成翻页 */
const AXIS_CONFIRM_MOVES = 2;
/** 首尾页继续外拖时的位移阻尼 */
const EDGE_RESISTANCE = 0.32;
/** 归位动画，260ms 与约定的翻页缓动一致 */
const PAGE_TRANSITION = "transform 260ms cubic-bezier(0.32, 0.72, 0, 1)";

const rootRef = ref<HTMLElement>();
const dragging = ref(false);
const dragPx = ref(0);

/** 单次触点交互状态：按下记 pending，接管横滑记 locked，交还纵滑记 rejected */
let pending = false;
let locked = false;
let rejected = false;
/** 本次手势累计满足横向主导的移动次数 */
let horizontalMoves = 0;
let pointerId = -1;
let startX = 0;
let startY = 0;
let startAt = 0;
/** 本次手势是否构成横滑，用于吞掉滑动尾部误触发的点击 */
let swiped = false;

/** 拖动时页面跟随手指，结算后交给 CSS 过渡归位 */
const trackStyle = computed(() => ({
  transform: `translateX(calc(${(-props.index * 100) / PAGE_COUNT}% + ${dragPx.value}px))`,
  transition: dragging.value ? "none" : PAGE_TRANSITION,
}));

/**
 * 首尾页继续外拖时做阻尼，避免整页被拖离屏幕
 * @param dx - 手指相对起点的横向位移
 * @returns 实际作用在页面上的位移
 */
const resist = (dx: number): number => {
  const atStart = props.index === 0 && dx > 0;
  const atEnd = props.index === PAGE_COUNT - 1 && dx < 0;
  return atStart || atEnd ? dx * EDGE_RESISTANCE : dx;
};

/**
 * 判断手势起点是否落在独占横滑的元素上，例如进度条滑块
 * @param target - pointerdown 的事件目标
 * @returns 是否跳过本次手势接管
 */
const isIgnored = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("[data-pager-ignore]") !== null;

/**
 * 记录触点起点，此时不拦截任何默认行为
 * @param event - pointerdown 事件
 */
const onPointerDown = (event: PointerEvent): void => {
  if (pending) return;
  if (!props.canFlip) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (isIgnored(event.target)) return;
  pending = true;
  locked = false;
  rejected = false;
  horizontalMoves = 0;
  swiped = false;
  dragging.value = false;
  dragPx.value = 0;
  pointerId = event.pointerId;
  startX = event.clientX;
  startY = event.clientY;
  startAt = Date.now();
};

/**
 * 只在横向意图连续成立后接管手势，竖向移动完整留给下滑收起与歌词滚动
 *
 * 单个移动事件就锁定会把「起手先横向抖一下、随后纵向拖动」的歌词手势误判成翻页，
 * 歌词一边滚动一边整页左右偏移；因此要求连续两次横向主导才锁定，未锁定前不移动轨道
 * @param event - pointermove 事件
 */
const onPointerMove = (event: PointerEvent): void => {
  if (!pending || event.pointerId !== pointerId) return;
  const dx = event.clientX - startX;
  const dy = event.clientY - startY;
  if (!locked && !rejected) {
    const horizontalIntent =
      Math.abs(dx) > Math.abs(dy) * AXIS_RATIO && Math.abs(dx) > AXIS_MIN_DISTANCE;
    if (!horizontalIntent) {
      horizontalMoves = 0;
      if (Math.abs(dy) > AXIS_MIN_DISTANCE) rejected = true;
      return;
    }
    horizontalMoves += 1;
    if (horizontalMoves < AXIS_CONFIRM_MOVES) return;
    locked = true;
    dragging.value = true;
    rootRef.value?.setPointerCapture(event.pointerId);
  }
  event.preventDefault();
  dragPx.value = resist(dx);
};

/**
 * 按位移或速度结算本次手势，未达阈值即回弹
 * @param event - pointerup / pointercancel 事件
 * @param cancelled - 手势是否被系统取消
 */
const settle = (event: PointerEvent, cancelled: boolean): void => {
  if (!pending || event.pointerId !== pointerId) return;
  const dx = event.clientX - startX;
  const elapsed = Math.max(Date.now() - startAt, 1);
  const width = rootRef.value?.clientWidth ?? window.innerWidth;
  const passed = Math.abs(dx) > width * FLIP_RATIO || Math.abs(dx / elapsed) > FLIP_VELOCITY;
  const step = dx > 0 ? -1 : 1;
  // 快速轻扫可能只报一个移动事件，未及锁定就抬手，此时按横向意图确认过的手势结算
  const tookOver = locked || horizontalMoves > 0;
  const next = tookOver && !cancelled && passed ? props.index + step : props.index;
  const target = Math.min(Math.max(next, 0), PAGE_COUNT - 1);
  swiped = tookOver && !cancelled && Math.abs(dx) > AXIS_MIN_DISTANCE;
  pending = false;
  locked = false;
  rejected = false;
  dragging.value = false;
  dragPx.value = 0;
  if (target !== props.index) emit("update:index", target);
};

/**
 * 吞掉横滑结束瞬间落在子元素上的误触点击
 * @param event - 冒泡到根节点的 click 事件
 */
const onClickCapture = (event: MouseEvent): void => {
  if (!swiped) return;
  swiped = false;
  event.stopPropagation();
  event.preventDefault();
};
</script>

<template>
  <div
    ref="rootRef"
    class="absolute inset-0 overflow-hidden touch-pan-y select-none"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="settle($event, false)"
    @pointercancel="settle($event, true)"
    @click.capture="onClickCapture"
  >
    <div class="flex h-full w-[200%]" :style="trackStyle">
      <section class="h-full w-1/2 shrink-0 overflow-hidden">
        <slot name="cover" />
      </section>
      <section class="h-full w-1/2 shrink-0 overflow-hidden">
        <slot name="lyric" />
      </section>
    </div>
  </div>
</template>
