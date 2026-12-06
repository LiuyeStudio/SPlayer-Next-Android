<script setup lang="ts">
import { useMediaStore } from "@/stores/media";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { useFavorite } from "@/composables/useFavorite";
import { useProgressLyric } from "@/composables/useProgressLyric";
import { useTimeFormat } from "@/composables/useTimeFormat";
import { resolvePlayMode } from "@/core/player/playMode";
import { can } from "@/platform/capabilities";
import * as player from "@/core/player";

/**
 * 移动端播放页的底部控制条
 *
 * 由 MobileLayout 统一渲染，翻页时保持不移动，歌词页与封面页共用同一套进度与控制器
 */
const media = useMediaStore();
const status = useStatusStore();
const settings = useSettingsStore();
const fav = useFavorite();
const { t } = useI18n();
const { timeDisplay, toggleTimeFormat } = useTimeFormat();
const { snapToNearestLyric } = useProgressLyric();
const { position, duration } = storeToRefs(status);
const { repeatMode, shuffleMode, heartMode, fmMode } = storeToRefs(status);
const { isDesktopLyricOpen } = storeToRefs(settings);

/** 当前歌曲，加载中时用队列当前项兜底 */
const track = computed(() => media.track ?? status.currentTrack);
const canFavorite = computed(() => !!track.value && fav.isSupported(track.value));
const liked = computed(() => (track.value ? fav.isLiked(track.value) : false));

/** 合并后的播放模式，模式按钮放在右列以免挤占播放键两侧的对称布局 */
const playMode = computed(() => resolvePlayMode(repeatMode.value, shuffleMode.value));

/** 模式按钮文案：FM 与心动模式说明各自的操作，其余按合并后的播放模式 */
const modeLabel = computed(() => {
  if (fmMode.value) return t("player.fm.dislike");
  if (heartMode.value) return t("player.heartMode.exit");
  return t(`player.playMode.${playMode.value}`);
});

/** 桌面歌词窗口两端都可用，能力缺失时隐藏入口 */
const lyricSupported = can("desktopLyric");

/**
 * 拖动结束后吸附到最近的歌词行再跳转
 * @param value - 滑块给出的目标进度（毫秒）
 */
const onSeekDragEnd = (value: number): void => {
  player.seek(snapToNearestLyric(value));
};

/** 切换当前歌曲的喜欢状态 */
const toggleFavorite = (): void => {
  if (track.value) void fav.toggle(track.value);
};

/** 切换桌面歌词浮窗，开关状态由主进程广播回流 */
const toggleDesktopLyric = (): void => {
  window.api.window.toggleDesktopLyric().catch(() => {});
};
</script>

<template>
  <div
    class="relative z-20 flex shrink-0 flex-col gap-3 px-5 pb-[calc(env(safe-area-inset-bottom)+0.875rem)] pt-1"
  >
    <div class="flex w-full items-center gap-2" data-pager-ignore>
      <span
        class="w-9 shrink-0 text-center text-[0.6875rem] tabular-nums text-cover/50"
        @click="toggleTimeFormat"
      >
        {{ timeDisplay[0] }}
      </span>
      <SSlider
        :model-value="position"
        :min="0"
        :max="duration"
        :step="100"
        :always-show-thumb="false"
        cover
        class="flex-1 touch-none"
        @drag-end="onSeekDragEnd"
      />
      <span
        class="w-9 shrink-0 text-center text-[0.6875rem] tabular-nums text-cover/50"
        @click="toggleTimeFormat"
      >
        {{ timeDisplay[1] }}
      </span>
    </div>

    <div
      class="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center"
      data-mobile-controls
      data-pager-ignore
    >
      <div class="flex items-center gap-2 justify-self-start">
        <SButton
          v-if="lyricSupported"
          type="cover"
          :variant="isDesktopLyricOpen ? 'tertiary' : 'ghost'"
          circle
          :size="38"
          :class="isDesktopLyricOpen ? undefined : 'text-cover/50'"
          :title="t('player.desktopLyric')"
          :aria-label="t('player.desktopLyric')"
          @click="toggleDesktopLyric"
        >
          <template #icon><IconLucideCaptions /></template>
        </SButton>
        <SButton
          v-if="canFavorite"
          type="cover"
          variant="ghost"
          circle
          :size="38"
          @click="toggleFavorite"
        >
          <template #icon>
            <SIconSwap :active="liked">
              <template #on><IconMaterialSymbolsFavoriteRounded /></template>
              <template #off><IconMaterialSymbolsFavoriteOutlineRounded /></template>
            </SIconSwap>
          </template>
        </SButton>
        <div v-else class="size-[38px] shrink-0" />
      </div>
      <PlayerControls compact :show-mode="false" class="justify-self-center" />
      <div class="flex items-center gap-0.5 justify-self-end">
        <SButton
          :type="fmMode ? 'default' : 'cover'"
          variant="ghost"
          circle
          :size="32"
          :disabled="fmMode"
          :title="modeLabel"
          :aria-label="modeLabel"
          @click="
            fmMode
              ? player.dislikeFmTrack()
              : heartMode
                ? player.exitHeartMode()
                : player.cyclePlayMode()
          "
        >
          <template #icon>
            <IconLucideHeartOff v-if="fmMode" />
            <IconSpHeartMode v-else-if="heartMode" />
            <IconLucideShuffle v-else-if="playMode === 'shuffle'" />
            <IconLucideRepeat1 v-else-if="playMode === 'one'" />
            <IconLucideRepeat v-else />
          </template>
        </SButton>
        <Toolbar cover compact />
      </div>
    </div>
  </div>
</template>
