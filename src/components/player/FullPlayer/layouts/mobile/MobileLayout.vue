<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { setPlayerExpanded } from "@/services/playerTransition";
import PlayerTopBar from "../../shared/PlayerTopBar.vue";
import QueuePanel from "../../shared/QueuePanel.vue";
import MobilePager from "./MobilePager.vue";
import MobileCoverPage from "./MobileCoverPage.vue";
import MobileLyricPage from "./MobileLyricPage.vue";

/** 圆点指示器对应的页面，顺序与 Pager 插槽一致 */
const PAGES = [
  { index: 0, label: "切换到封面页" },
  { index: 1, label: "切换到歌词页" },
] as const;

const status = useStatusStore();

/** 当前页索引，0 为封面页；向左滑动即切到右侧的歌词页 */
const index = ref(0);

/** 顶栏左侧按钮跟随当前页：歌词页退回封面页，封面页收起全屏 */
const onTopLeft = (): void => {
  if (index.value === 1) {
    index.value = 0;
    return;
  }
  setPlayerExpanded(false);
};
</script>

<template>
  <div class="absolute inset-0 flex flex-col">
    <PlayerTopBar compact>
      <template #left>
        <SButton type="cover" variant="ghost" circle :size="44" @click="onTopLeft">
          <template #icon>
            <IconLucideChevronDown v-if="index === 0" />
            <IconLucideChevronLeft v-else />
          </template>
        </SButton>
      </template>
      <template #right>
        <!-- 顶栏右侧留空：移动端不提供布局切换与窗口按钮，「更多」已并入底部功能行 -->
        <div class="size-11" aria-hidden="true" />
      </template>
    </PlayerTopBar>

    <div class="relative min-h-0 flex-1">
      <MobilePager v-model:index="index">
        <template #cover>
          <MobileCoverPage @open-lyric="index = 1" />
        </template>
        <template #lyric>
          <MobileLyricPage :active="index === 1" />
        </template>
      </MobilePager>
    </div>

    <MobileControls />

    <div
      class="pointer-events-none absolute inset-x-0 top-[calc(var(--safe-top)+1.125rem)] z-20 flex justify-center"
    >
      <div class="pointer-events-auto flex items-center rounded-full bg-cover/10">
        <button
          v-for="page in PAGES"
          :key="page.index"
          type="button"
          class="flex items-center justify-center px-1.5 py-2"
          :aria-label="page.label"
          @click="index = page.index"
        >
          <span
            class="block h-1.5 rounded-full transition-all duration-200"
            :class="index === page.index ? 'w-4 bg-cover' : 'w-1.5 bg-cover/40'"
          />
        </button>
      </div>
    </div>

    <QueuePanel v-if="status.fullQueueOpen" @close="status.fullQueueOpen = false" />
  </div>
</template>
