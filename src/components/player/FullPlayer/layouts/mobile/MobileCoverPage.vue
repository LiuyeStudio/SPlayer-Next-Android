<script setup lang="ts">
import type { Artist } from "@shared/types/player";
import { findLyricIndex } from "lyric-kit";
import { useMediaStore } from "@/stores/media";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { getValidArtists } from "@shared/utils/track";
import { getQualityLabel } from "@/utils/quality";
import { navigateToArtist } from "@/utils/navigate";
import PlayerCover from "../../shared/PlayerCover.vue";

const emit = defineEmits<{
  /** 请求切换到歌词页 */
  "open-lyric": [];
}>();

const media = useMediaStore();
const status = useStatusStore();
const settings = useSettingsStore();
const { t } = useI18n();

/** 顶栏占位高度，与 PlayerTopBar 的 min-h-14 加安全区保持一致 */
const TOP_INSET = "calc(var(--safe-top) + 3.5rem)";

/** 歌词提示文字渐变，用背景裁切实现上浓下淡 */
const LYRIC_GRADIENT_PRIMARY =
  "linear-gradient(to bottom, rgb(var(--s-cover) / 1), rgb(var(--s-cover) / 0.55))";
const LYRIC_GRADIENT_SECONDARY =
  "linear-gradient(to bottom, rgb(var(--s-cover) / 0.6), rgb(var(--s-cover) / 0.22))";

/** 横屏小窗竖向排布必然溢出，改为封面与信息左右分栏 */
const isLandscape = useMediaQuery("(max-height: 600px)");
/** 矮窗口收紧封面，给信息与操作区让出空间 */
const isShort = useMediaQuery("(max-height: 640px)");

/** 当前歌曲，加载中时用队列当前项兜底 */
const track = computed(() => media.track ?? status.currentTrack);
const artists = computed(() => getValidArtists(track.value?.artists));

/** 音质标签，与歌手同一行展示，避免占掉曲名下方的空间 */
const qualityLabel = computed(() => {
  const quality = media.detail?.quality ?? track.value?.quality;
  return quality ? getQualityLabel(quality) : "";
});

/** 封面边长：横屏按高度优先，矮窗口收紧宽度占比 */
const coverSize = computed(() => {
  if (isLandscape.value) return "min(46vh, 46vw)";
  if (isShort.value) return "min(40vh, 70vw)";
  return "min(46vh, 78vw)";
});

/**
 * 歌手是否可跳转：非本地来源需要有真实 id
 * @param artist - 待判定歌手
 * @returns 是否渲染为可点击链接
 */
const isArtistLinkable = (artist: Artist): boolean => {
  const source = track.value?.source;
  if (!artist.name) return false;
  if (source && source !== "local") return !!artist.id;
  return true;
};

/**
 * 跳转到歌手页
 * @param artist - 被点击的歌手
 */
const openArtist = (artist: Artist): void => {
  navigateToArtist(artist.name, {
    source: track.value?.source,
    artistId: artist.id,
    serverId: track.value?.serverId,
  });
};

/**
 * 取指定歌词行的纯文本
 * @param index - 歌词行索引
 * @returns 逐字片段拼接后的行文本
 */
const lineText = (index: number): string =>
  media.parsedLyric[index]?.words.map((word) => word.word).join("") ?? "";

/** 当前行索引，时间叠加单曲歌词偏移 */
const currentIndex = computed(() =>
  findLyricIndex(media.parsedLyric, status.position + status.lyricOffsetMs),
);

const hasLyric = computed(() => media.parsedLyric.length > 0);
const hintText = computed(() => (media.lyricLoading ? "歌词加载中" : "暂无歌词"));

/** 预览窗口固定五行，首尾两行做模糊淡化，中间三行清晰 */
const LYRIC_WINDOW_SIZE = 5;
/** 歌词字号与全屏歌词保持一致，避免两个界面观感割裂 */
const lyricFontSize = computed(() => {
  const size = Number(settings.lyric.fontSize);
  if (!Number.isFinite(size) || size <= 0) return 18;
  return Math.min(26, Math.max(16, Math.round(size)));
});
const lyricLineHeight = computed(() => Math.round(lyricFontSize.value * 1.55));

/** 预览窗口：以当前行为中心取五行，不足时补空行保持高度稳定 */
const windowLines = computed<{ key: string; text: string; isCurrent: boolean; isEdge: boolean }[]>(
  () => {
    const lines = media.parsedLyric;
    const current = currentIndex.value;
    const half = Math.floor(LYRIC_WINDOW_SIZE / 2);
    const items: { key: string; text: string; isCurrent: boolean; isEdge: boolean }[] = [];
    for (let offset = -half; offset <= half; offset += 1) {
      const index = current + offset;
      const inRange = index >= 0 && index < lines.length;
      items.push({
        key: `lyric-${index}`,
        text: inRange ? lineText(index) : "",
        isCurrent: offset === 0,
        isEdge: Math.abs(offset) === half,
      });
    }
    return items;
  },
);
</script>

<template>
  <div class="flex h-full flex-col text-cover">
    <div class="shrink-0" :style="{ height: TOP_INSET }" />
    <div
      class="flex min-h-0 flex-1"
      :class="isLandscape ? 'flex-row items-center gap-4 px-4' : 'flex-col'"
    >
      <div
        class="flex shrink-0 items-center justify-center"
        :class="isLandscape ? '' : 'mt-4 px-5'"
      >
        <div
          class="overflow-hidden rounded-2xl shadow-[0_16px_40px_-16px_rgba(0,0,0,0.55)]"
          :style="{ width: coverSize, height: coverSize }"
        >
          <PlayerCover class="size-full" />
        </div>
      </div>

      <div
        class="flex min-h-0 min-w-0 flex-1 flex-col justify-between"
        :class="
          isLandscape
            ? 'gap-2 py-2 pb-[calc(var(--safe-bottom)+0.5rem)]'
            : 'gap-4 px-5 pt-7 pb-[calc(var(--safe-bottom)+0.875rem)]'
        "
      >
        <div :class="isLandscape ? 'flex flex-col gap-2' : 'flex flex-col gap-4'">
          <div class="flex min-w-0 flex-col items-center gap-2">
            <SMarquee
              fit
              class="max-w-full text-[1.75rem] font-bold leading-[2.375rem] tracking-tight"
            >
              {{ track?.title ?? "" }}
            </SMarquee>
            <div class="flex w-full min-w-0 items-center justify-center gap-1.5">
              <template v-if="artists.length">
                <template v-for="(artist, index) in artists" :key="artist.id ?? artist.name">
                  <span v-if="index > 0" class="shrink-0 text-sm leading-5 text-cover/30">/</span>
                  <button
                    v-if="isArtistLinkable(artist)"
                    type="button"
                    class="truncate text-sm leading-5 text-cover/65 transition-colors active:text-cover"
                    @click="openArtist(artist)"
                  >
                    {{ artist.name }}
                  </button>
                  <span v-else class="truncate text-sm leading-5 text-cover/65">
                    {{ artist.name }}
                  </span>
                </template>
              </template>
              <span v-else class="text-sm leading-5 text-cover/40">
                {{ t("playlist.unknownArtist") }}
              </span>
              <span v-if="qualityLabel" class="shrink-0 text-sm leading-5 text-cover/25">·</span>
              <span
                v-if="qualityLabel"
                class="shrink-0 rounded-sm border border-cover/25 px-1 text-[0.625rem] leading-4 text-cover/55"
              >
                {{ qualityLabel }}
              </span>
            </div>
          </div>

          <button
            type="button"
            class="relative mt-1 flex w-full shrink-0 flex-col items-center justify-center overflow-hidden text-center"
            :style="{ height: `${lyricLineHeight * LYRIC_WINDOW_SIZE}px` }"
            @click="emit('open-lyric')"
          >
            <template v-if="hasLyric">
              <div
                :key="`lyric-roll-${currentIndex}`"
                class="s-lyric-roll flex w-full flex-col items-center"
              >
                <span
                  v-for="line in windowLines"
                  :key="line.key"
                  class="flex w-full items-center justify-center truncate bg-clip-text text-transparent"
                  :class="[
                    line.isCurrent ? 'font-semibold' : '',
                    line.isEdge ? 'opacity-45 blur-[2px]' : '',
                  ]"
                  :style="{
                    height: `${lyricLineHeight}px`,
                    lineHeight: `${lyricLineHeight}px`,
                    fontSize: `${line.isCurrent ? lyricFontSize : lyricFontSize - 1}px`,
                    backgroundImage: line.isCurrent
                      ? LYRIC_GRADIENT_PRIMARY
                      : LYRIC_GRADIENT_SECONDARY,
                  }"
                >
                  {{ line.text }}
                </span>
              </div>
            </template>
            <span
              v-else
              class="bg-clip-text text-sm leading-5 text-transparent"
              :style="{ backgroundImage: LYRIC_GRADIENT_SECONDARY }"
            >
              {{ hintText }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
