<script setup lang="ts">
import type { DropdownMenuItem } from "@/components/ui/SDropdownMenu.vue";
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import { setPlayerExpanded } from "@/services/playerTransition";
import { useSettingsDialog } from "@/settings/useSettingsDialog";
import { shouldCenterCover } from "@/utils/coverCentering";
import PlayerTopBar from "../../shared/PlayerTopBar.vue";
import QueuePanel from "../../shared/QueuePanel.vue";
import MobilePager from "./MobilePager.vue";
import MobileCoverPage from "./MobileCoverPage.vue";
import MobileLyricPage from "./MobileLyricPage.vue";

const status = useStatusStore();
const media = useMediaStore();
const settings = useSettingsStore();
const settingsDialog = useSettingsDialog();
const { t } = useI18n();

/** 顶栏右侧三点菜单，只放播放设置与歌词设置两类入口 */
const moreSettingsItems = computed<DropdownMenuItem[]>(() => [
  { key: "player", label: t("settings.group.player") },
  { key: "lyric", label: t("settings.group.lyric") },
]);

/**
 * 打开选中的设置分类
 * @param key - 设置分类 id
 */
const onMoreSettingsSelect = (key: string): void => {
  settingsDialog.show(key);
};

/** 当前页索引，0 为封面页；向左滑动即切到右侧的歌词页 */
const index = ref(0);

/** 歌词页是否可用：封面已居中收起歌词区时不再翻到空掉的歌词页 */
const lyricPageAvailable = computed(
  () =>
    !shouldCenterCover(
      settings.player.autoCenterCover,
      media.parsedLyric.length > 0,
      media.lyricLoading,
    ),
);

/** 歌词区收起时回到封面页，避免停在已经空掉的歌词页上 */
watch(lyricPageAvailable, (available) => {
  if (!available) index.value = 0;
});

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
      <!-- 移动端把播放设置与歌词设置从底部「更多」菜单挪到右上角独立的三点入口 -->
      <template #right>
        <div class="app-no-drag flex items-center">
          <SDropdownMenu
            :items="moreSettingsItems"
            side="bottom"
            align="end"
            cover
            @select="onMoreSettingsSelect"
          >
            <template #trigger>
              <SButton
                data-mobile-settings
                type="cover"
                variant="ghost"
                circle
                :size="44"
                :title="t('settings.title')"
                :aria-label="t('settings.title')"
              >
                <template #icon><IconLucideEllipsis /></template>
              </SButton>
            </template>
          </SDropdownMenu>
        </div>
      </template>
    </PlayerTopBar>

    <div class="relative min-h-0 flex-1">
      <MobilePager v-model:index="index" :can-flip="lyricPageAvailable">
        <template #cover>
          <MobileCoverPage @open-lyric="index = 1" />
        </template>
        <template #lyric>
          <MobileLyricPage :active="index === 1" />
        </template>
      </MobilePager>
    </div>

    <MobileControls />

    <QueuePanel v-if="status.fullQueueOpen" @close="status.fullQueueOpen = false" />
  </div>
</template>
