<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { useResponsiveLayout } from "@/composables/useResponsiveLayout";

const status = useStatusStore();
const media = useMediaStore();
const settings = useSettingsStore();
const { isPlaying, showLyric } = storeToRefs(status);
const { isCompact } = useResponsiveLayout();

/** 窄屏改为上下堆叠，封面按视口比例收缩 */
const coverBoxClass = computed(() =>
  isCompact.value ? "w-[min(52vw,30vh)]" : "w-[clamp(200px,85%,50vh)] -translate-y-[11vh]",
);

/** 加载中的歌曲使用队列当前项兜底 */
const displayTrack = computed(() => media.track ?? status.currentTrack);
const hasLyric = computed(() => media.parsedLyric.length > 0 || media.lyricLoading);
const coverWidth = computed(() => `${settings.player.coverLyricRatio * 100}%`);

/** 不看队列时封面是否居中 */
const centeredWithoutQueue = computed(
  () => !showLyric.value || (settings.player.autoCenterCover && !hasLyric.value),
);

const coverCentered = computed(() => !status.fullQueueOpen && centeredWithoutQueue.value);

const lyricVisible = computed(() => showLyric.value && hasLyric.value && !status.fullQueueOpen);

/** 歌词列：桌面按封面比例占位，窄屏占满堆叠后的剩余高度 */
const lyricColumnClass = computed(() => {
  if (isCompact.value) return "relative flex-1 min-h-0 w-full px-4 pb-2";
  const dimmed = coverCentered.value || status.fullQueueOpen;
  return [
    "absolute inset-y-0 right-0 pr-20 flex flex-col transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]",
    dimmed ? "opacity-0 pointer-events-none" : "opacity-100",
  ];
});

const lyricColumnStyle = computed(() =>
  isCompact.value ? undefined : { width: `calc(100% - ${coverWidth.value})` },
);

/** 窄屏队列已改为底部抽屉，列占位直接收起 */
const queueColumnClass = computed(() =>
  isCompact.value ? "hidden" : "absolute inset-y-0 right-0 pl-4 py-6 flex items-center",
);

const queueColumnStyle = computed(() =>
  isCompact.value ? undefined : { width: `calc(100% - ${coverWidth.value})` },
);

const toggleLyric = (): void => {
  if (status.fullQueueOpen) {
    status.fullQueueOpen = false;
    showLyric.value = true;
  } else {
    showLyric.value = !showLyric.value;
  }
};
</script>

<template>
  <PlayerTopBar>
    <template #left>
      <SButton
        type="cover"
        variant="ghost"
        circle
        :size="40"
        :disabled="!hasLyric"
        :class="lyricVisible ? 'opacity-100' : 'opacity-40'"
        @click="toggleLyric"
      >
        <template #icon><IconLucideTextQuote /></template>
      </SButton>
    </template>
  </PlayerTopBar>
  <div
    class="absolute inset-x-0 top-[calc(3.5rem_+_var(--safe-top))] bottom-[calc(5rem_+_var(--safe-bottom))]"
    :class="isCompact ? 'flex flex-col' : ''"
  >
    <!-- 左侧封面与信息-->
    <div
      class="flex items-center justify-center"
      :class="
        isCompact
          ? 'relative w-full flex-none pt-2'
          : 'absolute inset-y-0 left-0 px-12 transition-transform duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]'
      "
      :style="
        isCompact
          ? undefined
          : {
              width: coverWidth,
              transform: coverCentered ? 'translateX(calc(50vw - 50%))' : undefined,
            }
      "
    >
      <div class="relative" :class="coverBoxClass">
        <Transition name="scale-switch" mode="out-in">
          <div :key="displayTrack?.id">
            <PlayerCover
              class="w-full aspect-square rounded-[32px] shadow-[0_0_20px_10px_rgba(0,0,0,0.1)] [transition:transform_500ms_cubic-bezier(0.34,1.56,0.64,1),box-shadow_500ms_ease-out]"
              :class="isPlaying ? 'scale-100' : 'scale-90'"
            />
            <div :class="isCompact ? 'pt-4' : 'absolute top-full left-0 w-full pt-6'">
              <PlayerData :align="isCompact ? 'center' : 'left'" />
            </div>
          </div>
        </Transition>
      </div>
    </div>
    <!-- 右侧歌词 -->
    <div class="group" :class="lyricColumnClass" :style="lyricColumnStyle">
      <PlayerLyric :visible="lyricVisible" />
      <LyricActions />
    </div>
    <!-- 播放队列 -->
    <div
      :class="[queueColumnClass, status.fullQueueOpen ? '' : 'pointer-events-none']"
      :style="queueColumnStyle"
    >
      <Transition
        :enter-active-class="`transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)] ${centeredWithoutQueue ? 'delay-300' : ''}`"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
        leave-to-class="opacity-0"
      >
        <div v-if="status.fullQueueOpen" class="w-full h-full">
          <QueuePanel @close="status.fullQueueOpen = false" />
        </div>
      </Transition>
    </div>
  </div>
  <PlayerBottomBar />
</template>
