<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { resolvePlayMode } from "@/core/player/playMode";
import * as player from "@/core/player";

withDefaults(
  defineProps<{
    /** 紧凑模式 */
    compact?: boolean;
    /** 是否渲染播放模式按钮，移动端控制条把它放在右列 */
    showMode?: boolean;
  }>(),
  { compact: false, showMode: true },
);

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
  <div class="flex items-center" :class="compact ? 'gap-0' : 'gap-2.5'">
    <SButton
      class="will-change-transform"
      type="primary"
      variant="ghost"
      circle
      ripple
      :size="compact ? 32 : 38"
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
      :size="44"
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
      :size="compact ? 32 : 38"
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
      :size="compact ? 30 : 38"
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
