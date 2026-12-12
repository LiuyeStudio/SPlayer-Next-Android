<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { resolveToastBottom } from "@/utils/toastPlacement";
import { useToastAnchors } from "@/composables/useToastAnchor";
import { useToast, setMaxToasts, type ToastItem, type ToastType } from "@/composables/useToast";

const props = withDefaults(defineProps<{ max?: number }>(), { max: 5 });

setMaxToasts(props.max);

const { toasts, remove } = useToast();

const status = useStatusStore();
const anchors = useToastAnchors();

/**
 * 全部提示共用同一处定位：列表页让开底部播放条，全屏播放页让开进度条
 */
const bottom = computed(() =>
  resolveToastBottom({
    bar: anchors.bar,
    progress: status.isPlayerExpanded ? anchors.progress : null,
  }),
);

/**
 * 展开/收起全屏播放页时底边会从播放条高度跳到进度条高度，
 * 这段过渡会让提示条跟着全屏面板一起滑动，所以在切换瞬间临时关掉
 */
const suppressBottomTransition = ref(false);
let releaseFrame = 0;

watch(
  () => status.isPlayerExpanded,
  () => {
    suppressBottomTransition.value = true;
    cancelAnimationFrame(releaseFrame);
    // 隔两帧再放开，确保新位置已经按无过渡写入
    releaseFrame = requestAnimationFrame(() => {
      releaseFrame = requestAnimationFrame(() => {
        suppressBottomTransition.value = false;
      });
    });
  },
);

onBeforeUnmount(() => cancelAnimationFrame(releaseFrame));

/** 位置瞬变时用内联 transition 覆盖类上的 bottom 过渡，避免工具类互相抢占 */
const containerStyle = computed(() => ({
  bottom: `${bottom.value}px`,
  transition: suppressBottomTransition.value ? "none" : undefined,
}));

/**
 * 执行 toast 上的操作并关闭提示，避免用户重复点击
 * @param item - 带操作的 toast
 */
const handleAction = (item: ToastItem): void => {
  item.action?.onClick();
  remove(item.id);
};

/** 图标色 */
const iconStyles: Record<ToastType, string> = {
  default: "text-on-surface-variant",
  loading: "text-on-surface-variant",
  info: "text-blue-500",
  success: "text-green-600",
  warning: "text-amber-500",
  error: "text-red-500",
};

/** 离场时固定定位，避免队列收缩时跳位 */
const onBeforeLeave = (el: Element): void => {
  const htmlEl = el as HTMLElement;
  const rect = htmlEl.getBoundingClientRect();
  htmlEl.style.position = "fixed";
  htmlEl.style.top = `${rect.top}px`;
  htmlEl.style.left = `${rect.left}px`;
  htmlEl.style.width = `${rect.width}px`;
  htmlEl.style.margin = "0";
};
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-x-0 z-999 flex flex-col items-center gap-2 pointer-events-none transition-[bottom] duration-250 ease-out motion-reduce:transition-none"
      :style="containerStyle"
    >
      <TransitionGroup
        enter-active-class="transition-[opacity,transform] duration-250 ease-[cubic-bezier(0.4,0,0.2,1)]"
        leave-active-class="transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.4,0,1,1)]"
        enter-from-class="scale-95 opacity-0"
        leave-to-class="scale-95 opacity-0"
        move-class="transition-transform duration-200 ease-[cubic-bezier(0.4,0,0.2,1)]"
        @before-leave="onBeforeLeave"
      >
        <div
          v-for="item in toasts"
          :key="item.id"
          class="motion-enter pointer-events-auto border border-solid border-outline-variant/30 rounded-lg px-3.5 py-2.5 flex items-center gap-2.5 text-sm bg-surface-bright text-on-surface shadow-lg whitespace-nowrap will-change-transform"
        >
          <!-- 图标 -->
          <template v-if="item.icon !== false">
            <component
              :is="item.icon"
              v-if="item.icon"
              class="size-5 shrink-0"
              :class="iconStyles[item.type]"
            />
            <template v-else>
              <SLoading v-if="item.type === 'loading'" class="size-5 shrink-0" />
              <IconMaterialSymbolsChatBubbleRounded
                v-else-if="item.type === 'default'"
                class="size-5 shrink-0"
                :class="iconStyles.default"
              />
              <IconMaterialSymbolsInfoRounded
                v-else-if="item.type === 'info'"
                class="size-5 shrink-0"
                :class="iconStyles.info"
              />
              <IconMaterialSymbolsCheckCircleRounded
                v-else-if="item.type === 'success'"
                class="size-5 shrink-0"
                :class="iconStyles.success"
              />
              <IconMaterialSymbolsErrorRounded
                v-else-if="item.type === 'warning'"
                class="size-5 shrink-0"
                :class="iconStyles.warning"
              />
              <IconMaterialSymbolsCancelRounded
                v-else-if="item.type === 'error'"
                class="size-5 shrink-0"
                :class="iconStyles.error"
              />
            </template>
          </template>
          <span>{{ item.message }}</span>
          <button
            v-if="item.action"
            class="shrink-0 p-0 border-none bg-transparent text-xs font-medium text-primary hover:text-primary/70 cursor-pointer transition-colors duration-200"
            @click="handleAction(item)"
          >
            {{ item.action.label }}
          </button>
          <button
            v-if="item.closable"
            class="shrink-0 p-0 border-none bg-transparent opacity-40 hover:opacity-100 cursor-pointer text-current leading-0 transition-opacity duration-200"
            @click="remove(item.id)"
          >
            <IconLucideX class="size-3.5" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
