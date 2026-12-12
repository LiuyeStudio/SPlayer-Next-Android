<script setup lang="ts">
import { useMediaStore } from "@/stores/media";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import type { QualityLevel } from "@/utils/quality";
import { useDownload } from "@/composables/useDownload";
import DownloadQualityDialog from "@/components/modals/DownloadQualityDialog.vue";
import { useFavorite } from "@/composables/useFavorite";
import { useProgressLyric } from "@/composables/useProgressLyric";
import { useTimeFormat } from "@/composables/useTimeFormat";
import { useToastAnchor } from "@/composables/useToastAnchor";
import { resolvePlayMode } from "@/core/player/playMode";
import { can } from "@/platform/capabilities";
import * as player from "@/core/player";

/**
 * 移动端播放页的底部控制条
 *
 * 由 MobileLayout 统一渲染，翻页时保持不移动，歌词页与封面页共用同一套进度与控制器
 * 自上而下三行：进度、播放控制、功能按钮
 */
const media = useMediaStore();
const status = useStatusStore();
const settings = useSettingsStore();
const fav = useFavorite();
const { enqueue: enqueueDownload } = useDownload();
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

/** 合并后的播放模式，决定模式按钮的图标 */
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

/** 打开当前歌曲的评论弹窗，队列抽屉由 MobileLayout 根据开关状态渲染 */
const openComments = (): void => {
  if (track.value) status.showComments(track.value);
};

/** 下载入口只在用户开启下载功能且当前曲目可下载时出现 */
const canDownload = computed(
  () =>
    !!track.value &&
    track.value.source !== "local" &&
    track.value.source !== "plugin" &&
    settings.system.download.enabled,
);

/** 下载音质弹窗的开关，由下载按钮打开 */
const qualityDialogOpen = ref(false);

/** 下载按钮统一先让用户选音质，设置里的默认音质不再拦截选择 */
const onDownloadClick = (): void => {
  if (!track.value) return;
  qualityDialogOpen.value = true;
};

/**
 * 弹窗选定音质后入队，空音质表示跟随设置
 * @param quality - 弹窗选中的音质
 */
const onQualitySelect = (quality: QualityLevel | ""): void => {
  const current = track.value;
  if (!current) return;
  void enqueueDownload(current, quality ? { quality } : {});
};

/** 进度条上沿交给全局提示，播放页的提示落在进度条上方而不是盖住控制按钮 */
const progressAnchorRef = shallowRef<HTMLElement | null>(null);
useToastAnchor(progressAnchorRef, "progress");
</script>

<template>
  <div
    class="relative z-20 flex shrink-0 flex-col gap-1 px-5 pb-[calc(env(safe-area-inset-bottom)+0.875rem)] pt-1"
  >
    <div
      ref="progressAnchorRef"
      class="flex w-full items-center gap-2"
      data-mobile-progress
      data-pager-ignore
    >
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
      class="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center"
      data-mobile-controls
      data-pager-ignore
    >
      <div class="flex items-center justify-self-start">
        <SButton
          :type="fmMode ? 'default' : 'cover'"
          variant="ghost"
          circle
          :size="44"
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
      <PlayerControls large :show-mode="false" class="justify-self-center" />
      <div class="flex items-center justify-self-end">
        <SButton
          type="cover"
          :variant="status.fullQueueOpen ? 'tertiary' : 'ghost'"
          circle
          :size="44"
          :class="status.fullQueueOpen ? undefined : 'text-cover/50'"
          :title="t('playlist.title')"
          :aria-label="t('playlist.title')"
          @click="status.fullQueueOpen = !status.fullQueueOpen"
        >
          <template #icon><IconLucideListMusic /></template>
        </SButton>
      </div>
    </div>

    <!--
      功能行：所有入口都是本行的直接 flex 子项（Toolbar 用 spread 摊平），
      space-between 让相邻间距恒等、首个贴左、末个贴右，数量变化时自动重排；
      gap-x-2 只是间距下限，多出的空间仍由 space-between 均分，
      按钮超过一行容量时 flex-wrap 换行而不是把首尾挤出边缘
    -->
    <div
      class="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-2 gap-y-1"
      data-mobile-actions
      data-pager-ignore
    >
      <SButton
        v-if="track"
        data-mobile-action="comments"
        type="cover"
        variant="ghost"
        circle
        :size="40"
        :title="t('comments.name')"
        :aria-label="t('comments.name')"
        @click="openComments"
      >
        <template #icon><IconLucideMessageCircle /></template>
      </SButton>
      <SButton
        v-if="canFavorite"
        data-mobile-action="favorite"
        type="cover"
        variant="ghost"
        circle
        :size="40"
        :title="liked ? t('liked.action.remove') : t('liked.action.add')"
        :aria-label="liked ? t('liked.action.remove') : t('liked.action.add')"
        @click="toggleFavorite"
      >
        <template #icon>
          <SIconSwap :active="liked">
            <template #on><IconMaterialSymbolsFavoriteRounded /></template>
            <template #off><IconMaterialSymbolsFavoriteOutlineRounded /></template>
          </SIconSwap>
        </template>
      </SButton>
      <SButton
        v-if="canDownload"
        data-mobile-action="download"
        type="cover"
        variant="ghost"
        circle
        :size="40"
        :title="t('download.button')"
        :aria-label="t('download.button')"
        @click="onDownloadClick"
      >
        <template #icon><IconLucideDownload /></template>
      </SButton>
      <SButton
        v-if="lyricSupported"
        type="cover"
        :variant="isDesktopLyricOpen ? 'tertiary' : 'ghost'"
        circle
        :size="40"
        :class="isDesktopLyricOpen ? undefined : 'text-cover/50'"
        :title="t('player.desktopLyric')"
        :aria-label="t('player.desktopLyric')"
        @click="toggleDesktopLyric"
      >
        <template #icon><IconLucideCaptions /></template>
      </SButton>
      <Toolbar cover compact spread :size="40" :show-queue="false" />
    </div>

    <DownloadQualityDialog
      v-model:open="qualityDialogOpen"
      :track="track"
      @select="onQualitySelect"
    />
  </div>
</template>
