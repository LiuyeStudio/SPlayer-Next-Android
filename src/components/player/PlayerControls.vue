<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { resolvePlayMode } from "@/core/player/playMode";
import * as player from "@/core/player";

const props = withDefaults(
  defineProps<{
    /** 紧凑模式 */
    compact?: boolean;
    /** 是否渲染播放模式按钮，移动端控制条把它放在右列 */
    showMode?: boolean;
    /** 放大模式：全屏播放页底部控制行用更大的拇指命中区域 */
    large?: boolean;
  }>(),
  { compact: false, showMode: true, large: false },
);

/** 上一首与下一首尺寸，放大模式给到 48 保证单手命中 */
const sideSize = computed(() => (props.large ? 48 : props.compact ? 32 : 38));
/** 播放键尺寸，放大模式 56 */
const playSize = computed(() => (props.large ? 56 : 44));
/** 模式键尺寸，随两侧按钮同比放大 */
const modeSize = computed(() => (props.large ? 40 : props.compact ? 30 : 38));
/** 行间距，放大模式拉开三键避免误触 */
const gapClass = computed(() => (props.large ? "gap-3" : props.compact ? "gap-0" : "gap-2.5"));

const { t } = useI18n();
const status = useStatusStore();
const media = useMediaStore();
const { isPlaying, isLoading, repeatMode, shuffleMode, heartMode, fmMode } = storeToRefs(status);

const hasTrack = computed(() => !!media.track);

/** 合并后的播放模式，决定模式按钮的图标与是否高亮 */
const playMode = computed(() => resolvePlayMode(repeatMode.value, shuffleMode.value));

/** 模式按钮文案：FM 与心动模式说明各自的操作，其余按合并后的播放模式 */
const modeLabel = computed(() => {
  if (fmMode.value) return t("player.fm.dislike");
  if (heartMode.value) return t("player.heartMode.exit");
  return t(`player.playMode.${playMode.value}`);
});
</script>

<template>
  <div class="flex items-center" :class="gapClass">
    <SButton
      class="will-change-transform"
      type="primary"
      variant="ghost"
      circle
      ripple
      :size="sideSize"
      :disabled="!hasTrack || fmMode"
      @click="player.prevTrack()"
    >
      <template #icon><IconLucideSkipBack /></template>
    </SButton>
    <SButton
      type="primary"
      variant="secondary"
      circle
      ripple
      :class="[compact ? 'mx-0.5' : 'mx-1', 'will-change-transform']"
      :size="playSize"
      :loading="isLoading"
      :disabled="!hasTrack && !isLoading"
      @click="player.togglePlay()"
    >
      <template #icon>
        <SIconSwap :active="isPlaying">
          <template #on><IconLucidePause /></template>
          <template #off><IconLucidePlay /></template>
        </SIconSwap>
      </template>
    </SButton>
    <SButton
      class="will-change-transform"
      type="primary"
      variant="ghost"
      circle
      ripple
      :size="sideSize"
      :disabled="!hasTrack"
      @click="player.nextTrack()"
    >
      <template #icon><IconLucideSkipForward /></template>
    </SButton>
    <SButton
      v-if="showMode"
      class="will-change-transform"
      :type="fmMode ? 'default' : 'primary'"
      variant="ghost"
      circle
      ripple
      :size="modeSize"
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
  </div>
</template>
