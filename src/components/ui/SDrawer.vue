<script setup lang="ts">
import { usePopupZIndex } from "@/composables/useZIndex";

export interface SDrawerProps {
  /** 控制打开状态（v-model:open） */
  open?: boolean;
  /** 是否为模态（显示遮罩、阻止外部交互） */
  modal?: boolean;
  /** 抽屉方向 */
  side?: "left" | "right";
  /** 抽屉宽度，支持 CSS 值 */
  width?: string;
  /** 标题（无障碍必需，不传则视觉隐藏） */
  title?: string;
  /** 描述文本 */
  description?: string;
  /** 是否显示关闭按钮 */
  closable?: boolean;
  /** 铺满状态栏与手势条安全区，移动端使用 */
  safeArea?: boolean;
  /** 封面主题模式 */
  cover?: boolean;
}

const props = withDefaults(defineProps<SDrawerProps>(), {
  modal: true,
  side: "right",
  width: "320px",
  closable: true,
  safeArea: false,
  cover: false,
});

const emit = defineEmits<{
  "update:open": [value: boolean];
}>();

const { zIndex, onOpenChange } = usePopupZIndex();

const isOpen = ref(props.open ?? false);

watch(
  () => props.open,
  (val) => {
    if (val !== undefined) isOpen.value = val;
  },
);

watch(isOpen, onOpenChange, { immediate: true });

/**
 * 切换抽屉打开状态并同步给父组件
 * @param val - 目标状态
 */
const setOpen = (val: boolean): void => {
  isOpen.value = val;
  emit("update:open", val);
};

/** 侧滑判定：横向位移超过面板宽度的四成即关闭，起手 8px 内不锁定方向 */
const CLOSE_RATIO = 0.4;
const SWIPE_SLOP = 8;
/** 轻划收起阈值（px/s）：位移不足四成宽度时，朝收起方向的甩动速度超过它同样关闭 */
const CLOSE_VELOCITY = 360;
/** 侧滑收尾动画时长，与 UnoCSS 的 drawer-out 对齐；遮罩跟随面板，避免末段面板压在未压暗的页面上 */
const PANEL_SETTLE_MS = 200;

/** 滑出关闭期间动画由本组件接管，不再挂载 UnoCSS 的关闭关键帧，避免两段位移互相覆盖 */
const swipeClosing = ref(false);
/** 滑出关闭动画进行中，期间忽略新手势，避免把面板停在半路又等不到 Radix 关闭 */
let closingBySwipe = false;

const contentClass = computed(() => {
  const base = [
    "fixed top-0 bottom-0 flex flex-col focus:outline-none touch-pan-y",
    props.cover
      ? "bg-transparent text-cover shadow-none"
      : "bg-surface-bright text-on-surface shadow-xl",
  ];

  if (props.side === "left") {
    base.push("left-0 rounded-r-3", "data-[state=open]:animate-drawer-in-left");
    if (!swipeClosing.value) base.push("data-[state=closed]:animate-drawer-out-left");
  } else {
    base.push("right-0 rounded-l-3", "data-[state=open]:animate-drawer-in-right");
    if (!swipeClosing.value) base.push("data-[state=closed]:animate-drawer-out-right");
  }

  return base;
});

const overlayClass = computed(() => [
  "fixed inset-0",
  "data-[state=open]:animate-overlay-in",
  ...(swipeClosing.value ? [] : ["data-[state=closed]:animate-overlay-out"]),
  props.cover ? "bg-black/30 backdrop-blur-xl" : "bg-black/40",
]);

/** 面板基础样式：位移与过渡全部由手势直接写 DOM，不再经过响应式渲染 */
const panelStyle = computed(() => ({
  width: props.width,
  zIndex: zIndex.value,
  ...(props.safeArea
    ? {
        paddingTop: "var(--safe-top)",
        paddingBottom: "var(--safe-bottom)",
      }
    : {}),
}));

const overlayRef = ref<{ $el?: unknown } | null>(null);

/** 手势期间持有的面板与遮罩元素，直接改样式，避免每帧触发重渲染 */
let panelEl: HTMLElement | null = null;
let overlayEl: HTMLElement | null = null;
let settleAnimations: Animation[] = [];

let startX = 0;
let startY = 0;
let axis: "none" | "horizontal" | "vertical" = "none";
let pointerId: number | null = null;
let dragging = false;
let dragOffset = 0;
let panelWidth = 0;
/** 最近一次横向采样的坐标与时刻，抬起时据此估算甩动速度 */
let lastSampleX = 0;
let lastSampleAt = 0;
/** 拖动结束后浏览器仍会派发 click，用它拦掉紧随其后的误触 */
let suppressClick = false;

/**
 * 解析组件 ref 对应的真实 DOM，Radix 单根组件拿到的就是面板或遮罩元素
 * @param target - 组件实例引用
 * @returns 对应的元素，尚未挂载时为 null
 */
const resolveElement = (target: { $el?: unknown } | null): HTMLElement | null => {
  const el = target?.$el;
  return el instanceof HTMLElement ? el : null;
};

/**
 * 是否处于减少动效状态，属性已覆盖应用开关与系统偏好
 * @returns 需要瞬时完成收尾动画时返回 true
 */
const prefersReducedMotion = (): boolean =>
  document.documentElement.hasAttribute("data-reduced-motion") ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * 读取面板当前的实际横向位移，手势接管动画时据此避免跳变
 * @param el - 抽屉面板
 * @returns 当前横向位移，px
 */
const readTranslateX = (el: HTMLElement): number => {
  const value = getComputedStyle(el).translate;
  if (!value || value === "none") return 0;

  const [x = "0"] = value.split(" ");
  const numeric = Number.parseFloat(x);
  if (!Number.isFinite(numeric)) return 0;

  return x.endsWith("%") ? (numeric / 100) * el.offsetWidth : numeric;
};

/**
 * 记录横向采样点，抬起时用最后一段位移估算甩动速度
 * @param clientX - 当前横坐标
 */
const recordSample = (clientX: number): void => {
  lastSampleX = clientX;
  lastSampleAt = performance.now();
};

/**
 * 估算抬起瞬间的横向速度，只取最后一段位移，停住后再松手不会被算成快速划动
 * @param clientX - 抬起点横坐标
 * @returns 带符号的横向速度，向右为正，px/s
 */
const readReleaseVelocity = (clientX: number): number => {
  const elapsed = performance.now() - lastSampleAt;
  if (elapsed <= 0) return 0;
  // 不足一个帧周期的采样按 16ms 计，避免两个相邻事件之间的抖动被放大成高速
  const span = Math.max(elapsed, 16);
  return ((clientX - lastSampleX) / span) * 1000;
};

/**
 * 把当前手势位移直接写进面板与遮罩的内联样式
 * @param offset - 相对原位的横向位移，向左为负
 */
const applyDrag = (offset: number): void => {
  if (!panelEl) return;

  const clamped =
    props.side === "left"
      ? Math.max(-panelWidth, Math.min(0, offset))
      : Math.min(panelWidth, Math.max(0, offset));

  dragOffset = clamped;
  panelEl.style.translate = `${clamped}px`;

  if (overlayEl) {
    const progress = panelWidth > 0 ? Math.min(1, Math.abs(clamped) / panelWidth) : 0;
    overlayEl.style.opacity = String(1 - progress);
  }
};

/** 中断尚未结束的收尾动画，并把当前进度固化成内联样式，避免动画填充值继续压制新手势 */
const stopSettleAnimations = (): void => {
  if (!settleAnimations.length) return;

  const panel = panelEl;
  const overlay = overlayEl;
  const offset = panel ? readTranslateX(panel) : 0;
  const opacity = overlay ? getComputedStyle(overlay).opacity : "";

  for (const animation of settleAnimations) animation.cancel();
  settleAnimations = [];

  if (panel) panel.style.translate = `${offset}px`;
  if (overlay && opacity) overlay.style.opacity = opacity;
};

/**
 * 播放一次性收尾动画，结束后固化终态并释放动画对象
 * @param toOffset - 目标横向位移，px
 * @param toOpacity - 遮罩目标不透明度
 * @param easing - 收尾缓动曲线，与关闭关键帧保持一致
 * @param onFinish - 动画结束后的收尾动作
 */
const runSettle = (
  toOffset: number,
  toOpacity: number,
  easing: string,
  onFinish: () => void,
): void => {
  const panel = panelEl;
  if (!panel) return;

  const overlay = overlayEl;
  /** 先写终态再销毁动画，避免动画填充值撤销的瞬间回到拖动位置 */
  const finish = (): void => {
    panel.style.translate = `${toOffset}px`;
    if (overlay) overlay.style.opacity = String(toOpacity);

    for (const animation of settleAnimations) animation.cancel();
    settleAnimations = [];
    onFinish();
  };

  if (prefersReducedMotion()) {
    finish();
    return;
  }

  const animations = [
    panel.animate([{ translate: `${dragOffset}px` }, { translate: `${toOffset}px` }], {
      duration: PANEL_SETTLE_MS,
      easing,
      fill: "forwards",
    }),
  ];

  if (overlay) {
    animations.push(
      overlay.animate(
        [{ opacity: Number(getComputedStyle(overlay).opacity) }, { opacity: toOpacity }],
        { duration: PANEL_SETTLE_MS, easing, fill: "forwards" },
      ),
    );
  }

  settleAnimations = animations;
  animations[0].addEventListener("finish", finish, { once: true });
};

/** 未越过阈值时把面板与遮罩弹回原位，并清掉拖动期间的临时样式 */
const springBack = (): void => {
  if (!panelEl) return;

  runSettle(0, 1, "cubic-bezier(0.2, 0, 0, 1)", () => {
    dragOffset = 0;
    panelEl?.style.removeProperty("translate");
    panelEl?.style.removeProperty("will-change");
    overlayEl?.style.removeProperty("opacity");
  });
};

/** 越过阈值时滑出面板，动画结束后再让 Radix 无动画卸载，消除两段动画的竞争 */
const closeBySwipe = (): void => {
  const panel = panelEl;
  if (!panel) return;

  closingBySwipe = true;
  const distance = props.side === "left" ? -panelWidth : panelWidth;

  runSettle(distance, 0, "cubic-bezier(0.2, 0, 0, 1)", () => {
    panel.style.translate = props.side === "left" ? "-100%" : "100%";
    panel.style.removeProperty("will-change");
    if (overlayEl) overlayEl.style.opacity = "0";

    swipeClosing.value = true;
    setOpen(false);
  });
};

/**
 * 结束手势：按位移或甩动速度决定回弹或滑出
 * @param clientX - 抬起点横坐标，系统取消手势时为 null
 * @param allowClose - 是否允许关闭，系统取消时保持打开
 */
const settleGesture = (clientX: number | null, allowClose: boolean): void => {
  if (!panelEl) return;

  const wasDragging = dragging;
  if (wasDragging && clientX !== null) applyDrag(clientX - startX);

  const velocity = wasDragging && clientX !== null ? readReleaseVelocity(clientX) : 0;
  const closingVelocity = props.side === "left" ? -velocity : velocity;

  suppressClick = wasDragging;
  dragging = false;
  axis = "none";
  pointerId = null;
  panelEl?.style.removeProperty("user-select");

  if (!wasDragging && dragOffset === 0) return;

  const passed = Math.abs(dragOffset) > panelWidth * CLOSE_RATIO;
  const flung = Math.abs(dragOffset) >= SWIPE_SLOP && closingVelocity > CLOSE_VELOCITY;

  if (allowClose && (passed || flung)) {
    closeBySwipe();
    return;
  }

  springBack();
};

/**
 * 拖动结束后在捕获阶段拦掉紧随手指抬起的 click，避免误触侧栏条目
 * @param event - 面板上的点击事件
 */
const onClickCapture = (event: MouseEvent): void => {
  if (!suppressClick) return;
  suppressClick = false;
  event.stopPropagation();
  event.preventDefault();
};

/**
 * 记录手势起点，触摸、手写笔与鼠标左键都参与，右键与中键交给浏览器
 * @param event - 面板上的 pointerdown 事件
 */
const onPointerDown = (event: PointerEvent): void => {
  if (!event.isPrimary || event.button !== 0) return;
  // 旧 WebView 不支持 translate 属性，写进去面板不动但遮罩仍会变淡，松手后才消失更像卡死
  if (!CSS.supports("translate", "1px")) return;
  if (closingBySwipe) return;

  const el = event.currentTarget;
  if (!(el instanceof HTMLElement)) return;

  suppressClick = false;
  panelEl = el;
  overlayEl = resolveElement(overlayRef.value);
  stopSettleAnimations();

  panelWidth = el.offsetWidth;
  dragOffset = readTranslateX(el);
  startX = event.clientX;
  startY = event.clientY;
  recordSample(event.clientX);
  axis = "none";
  dragging = false;
  pointerId = event.pointerId;
};

/**
 * 锁定手势方向后直接写样式，横向位移全部在这一层完成
 * @param event - 面板上的 pointermove 事件
 */
const onPointerMove = (event: PointerEvent): void => {
  if (event.pointerId !== pointerId || !panelEl) return;
  // 鼠标在面板外松开时收不到 pointerup，靠 buttons 挡掉残留移动，免得重新移入就把面板拖走
  if (event.pointerType === "mouse" && event.buttons === 0) return;

  const dx = event.clientX - startX;
  const dy = event.clientY - startY;

  if (axis === "none") {
    if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) return;
    axis = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
    if (axis === "horizontal") {
      dragging = true;
      panelEl.style.willChange = "translate";
      panelEl.style.userSelect = "none";
      // 锁定后才捕获指针：鼠标没有隐式捕获，移出面板会丢掉 up；点按阶段不捕获以免劫持 click
      panelEl.setPointerCapture(event.pointerId);
    }
  }

  recordSample(event.clientX);

  if (!dragging || axis !== "horizontal") return;

  applyDrag(dx);
};

/**
 * 手指抬起：按最终位移收尾
 * @param event - 面板上的 pointerup 事件
 */
const onPointerUp = (event: PointerEvent): void => {
  if (event.pointerId !== pointerId) return;
  settleGesture(event.clientX, true);
};

/**
 * 手势被系统接管（如纵向滚动）：回弹且不关闭
 * @param event - 面板上的 pointercancel 事件
 */
const onPointerCancel = (event: PointerEvent): void => {
  if (event.pointerId !== pointerId) return;
  settleGesture(null, false);
};

/** 关闭后清理手势引用，重新打开时恢复关键帧关闭动画 */
watch(isOpen, (val) => {
  closingBySwipe = false;

  if (val) {
    swipeClosing.value = false;
    dragOffset = 0;
    return;
  }

  stopSettleAnimations();
  panelEl = null;
  overlayEl = null;
});

onBeforeUnmount(() => {
  for (const animation of settleAnimations) animation.cancel();
  settleAnimations = [];
  panelEl?.style.removeProperty("will-change");
  panelEl = null;
  overlayEl = null;
});
</script>

<template>
  <DialogRoot :open="isOpen" :modal="modal" @update:open="setOpen">
    <!-- 触发器插槽-->
    <DialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </DialogTrigger>

    <DialogPortal>
      <!-- 遮罩层-->
      <DialogOverlay
        v-if="modal"
        ref="overlayRef"
        :style="{ zIndex }"
        :class="overlayClass"
        @click="setOpen(false)"
      />

      <!-- 抽屉面板 -->
      <DialogContent
        :class="contentClass"
        :style="panelStyle"
        @click.capture="onClickCapture"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
      >
        <!-- 无障碍标题（始终存在，视觉隐藏） -->
        <DialogTitle class="sr-only">{{ title ?? "抽屉" }}</DialogTitle>
        <DialogDescription class="sr-only">{{ description ?? "" }}</DialogDescription>

        <!-- 头部 -->
        <div v-if="$slots.header || title || closable" class="flex items-center shrink-0 px-4 py-3">
          <div class="flex-1 min-w-0">
            <slot name="header">
              <span v-if="title" class="text-sm font-semibold truncate">{{ title }}</span>
            </slot>
          </div>
          <DialogClose v-if="closable" as-child>
            <SButton
              :type="cover ? 'cover' : 'default'"
              variant="ghost"
              size="small"
              circle
              class="ml-auto shrink-0"
            >
              <template #icon>
                <IconLucideX />
              </template>
            </SButton>
          </DialogClose>
        </div>

        <!-- 内容 -->
        <div class="flex-1 overflow-y-auto">
          <slot />
        </div>

        <!-- 底部操作 -->
        <div v-if="$slots.footer" class="shrink-0 px-4 py-3 flex items-center justify-end gap-2">
          <slot name="footer" :close="() => setOpen(false)" />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
