<script setup lang="ts">
import QueueList from "@/components/player/shared/QueueList.vue";
import { useResponsiveLayout } from "@/composables/useResponsiveLayout";

const emit = defineEmits<{ close: [] }>();

const { isCompact } = useResponsiveLayout();

const DRAG_CLOSE_DISTANCE = 80;
const DRAG_CLOSE_VELOCITY = 0.5;

const sheetOffset = ref(0);
const dragging = ref(false);
let dragStartY = 0;
let dragLastY = 0;
let dragStartAt = 0;

/** 抽屉下移量与过渡：拖动中不设过渡，松手后回弹 */
const sheetStyle = computed(() => {
  if (!isCompact.value || sheetOffset.value <= 0) return undefined;
  return {
    transform: `translateY(${sheetOffset.value}px)`,
    transition: dragging.value ? "none" : "transform 220ms ease-out",
  };
});

/**
 * 记录抽屉拖动的起点
 * @param event - 触摸事件
 */
const onDragStart = (event: TouchEvent): void => {
  const touch = event.touches[0];
  if (!touch) return;
  dragging.value = true;
  dragStartY = touch.clientY;
  dragLastY = dragStartY;
  dragStartAt = performance.now();
  sheetOffset.value = 0;
};

/**
 * 跟随手指下移抽屉
 * @param event - 触摸事件
 */
const onDragMove = (event: TouchEvent): void => {
  const touch = event.touches[0];
  if (!dragging.value || !touch) return;
  dragLastY = touch.clientY;
  sheetOffset.value = Math.max(0, dragLastY - dragStartY);
};

/** 位移或速度达标时关闭抽屉，否则回弹 */
const onDragEnd = (): void => {
  if (!dragging.value) return;
  dragging.value = false;
  const elapsed = Math.max(1, performance.now() - dragStartAt);
  const velocity = (dragLastY - dragStartY) / elapsed;
  const shouldClose = sheetOffset.value > DRAG_CLOSE_DISTANCE || velocity > DRAG_CLOSE_VELOCITY;
  if (shouldClose) {
    emit("close");
    return;
  }
  sheetOffset.value = 0;
};
</script>

<template>
  <Teleport to="body" :disabled="!isCompact">
    <Transition :name="isCompact ? 'queue-sheet' : 'queue-fade'" appear>
      <!-- 窄屏：底部抽屉，支持从把手下滑关闭 -->
      <div v-if="isCompact" class="fixed inset-0 z-300 flex flex-col justify-end">
        <div class="absolute inset-0 bg-black/45" @click="emit('close')" />
        <div
          class="relative flex flex-col h-[72vh] rounded-t-3xl border-t border-cover/15 bg-cover/10 backdrop-blur-2xl pb-[env(safe-area-inset-bottom)]"
          :style="sheetStyle"
        >
          <div
            class="shrink-0 flex justify-center pt-3 pb-2 touch-none"
            @touchstart="onDragStart"
            @touchmove.prevent="onDragMove"
            @touchend="onDragEnd"
            @touchcancel="onDragEnd"
          >
            <span class="h-1 w-12 rounded-full bg-cover/35" />
          </div>
          <QueueList compact class="min-h-0 px-4" @close="emit('close')" />
        </div>
      </div>
      <!-- 宽屏：行内列布局 -->
      <div v-else class="flex flex-col h-full text-cover">
        <QueueList @close="emit('close')" />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.queue-sheet-enter-active,
.queue-sheet-leave-active {
  transition: opacity 220ms ease-out;
}

.queue-sheet-enter-active > div:last-child,
.queue-sheet-leave-active > div:last-child {
  transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1);
}

.queue-sheet-enter-from,
.queue-sheet-leave-to {
  opacity: 0;
}

.queue-sheet-enter-from > div:last-child,
.queue-sheet-leave-to > div:last-child {
  transform: translateY(100%);
}

.queue-fade-enter-active,
.queue-fade-leave-active {
  transition: opacity 200ms ease-out;
}

.queue-fade-enter-from,
.queue-fade-leave-to {
  opacity: 0;
}
</style>
