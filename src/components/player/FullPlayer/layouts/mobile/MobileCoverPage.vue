<script setup lang="ts">
import type { Artist } from "@shared/types/player";
import { findLyricIndex } from "lyric-kit";
import { useMediaStore } from "@/stores/media";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { getValidArtists } from "@shared/utils/track";
import { getQualityLabel } from "@/utils/quality";
import { navigateToArtist } from "@/utils/navigate";
import { setPlayerExpanded } from "@/services/playerTransition";
import { resolvePreviewFontSize } from "@/utils/lyric/fontSize";
import { buildPreviewWindow, fitPreviewRows } from "@/utils/lyric/previewWindow";
import PlayerCover from "../../shared/PlayerCover.vue";

const emit = defineEmits<{
  /** 请求切换到歌词页 */
  "open-lyric": [];
}>();

const media = useMediaStore();
const status = useStatusStore();
const settings = useSettingsStore();
const router = useRouter();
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
 * 歌手是否可跳转：本地按名称聚合，其余来源要有真实 id，插件音源退回按名称搜索
 * @param artist - 待判定歌手
 * @returns 是否渲染为可点击链接
 */
const isArtistLinkable = (artist: Artist): boolean => {
  if (!artist.name) return false;
  const source = track.value?.source;
  if (source === "plugin") return true;
  if (!source || source === "local") return true;
  return !!artist.id;
};

/**
 * 按名称搜索歌手，沿用当前插件音源的上下文
 * @param artist - 被点击的歌手
 */
const searchArtist = (artist: Artist): void => {
  const plugin = track.value?.plugin;
  void router.push({
    name: "search",
    query: {
      q: artist.name,
      ...(plugin ? { plugin: plugin.pluginId, source: plugin.source } : {}),
    },
  });
};

/**
 * 跳转到歌手页，插件音源没有详情页接口时退回搜索
 * @param artist - 被点击的歌手
 */
const openArtist = (artist: Artist): void => {
  if (track.value?.source === "plugin") {
    searchArtist(artist);
    setPlayerExpanded(false);
    return;
  }
  const navigated = navigateToArtist(artist.name, {
    source: track.value?.source,
    artistId: artist.id,
    serverId: track.value?.serverId,
  });
  // 播放页盖在所有路由之上，跳转后不收起就会停在播放页
  if (navigated) setPlayerExpanded(false);
};

/** 当前行索引，时间叠加单曲歌词偏移 */
const currentIndex = computed(() =>
  findLyricIndex(media.parsedLyric, status.position + status.lyricOffsetMs),
);

const hasLyric = computed(() => media.parsedLyric.length > 0);
const hintText = computed(() => (media.lyricLoading ? "歌词加载中" : "暂无歌词"));

/** 预览窗口固定三行，当前行居中，上下两行做模糊淡化 */
const LYRIC_WINDOW_SIZE = 3;
/** 当前行折行后的最大行数，超出用省略号收尾 */
const CURRENT_MAX_LINES = 2;
/** 字号与全屏歌词共用设置但收窄一档，长句才有换行余地 */
const lyricFontSize = computed(() => resolvePreviewFontSize(settings.lyric.fontSize));
const lyricLineHeight = computed(() => Math.round(lyricFontSize.value * 1.55));
/** 窗口高度恒为三行，当前行折行时靠少显示一句相邻歌词保持总行数不变 */
const lyricWindowHeight = computed(() => lyricLineHeight.value * LYRIC_WINDOW_SIZE);

/** 预览窗口：以当前行为中心取三行，不足时补空行保持高度稳定，间奏行显示等待点 */
const windowLines = computed(() =>
  buildPreviewWindow(media.parsedLyric, currentIndex.value, LYRIC_WINDOW_SIZE),
);

/** 当前行元素，用于测量它是否折成了两行 */
const currentLineEl = ref<HTMLElement | null>(null);
/** 当前行是否折行，折行时让出最后一句以免总行数变成四行 */
const currentWrapped = ref(false);

/**
 * 记录当前行元素引用
 * @param el - 绑定到当前行时的 DOM 元素，解绑时为 null
 * @param isCurrent - 该行是否为当前播放行
 */
const bindCurrentLine = (
  el: Element | ComponentPublicInstance | null,
  isCurrent: boolean,
): void => {
  if (!isCurrent) return;
  currentLineEl.value = el instanceof HTMLElement ? el : null;
};

/** 按元素实际高度判定当前行是否折行 */
const measureCurrentLine = (): void => {
  const element = currentLineEl.value;
  currentWrapped.value =
    element !== null && element.offsetHeight > lyricLineHeight.value * (CURRENT_MAX_LINES - 0.6);
};

/** 实际渲染的窗口行，当前行折行时裁掉最后一句，视觉上仍是三行 */
const renderedLines = computed(() => fitPreviewRows(windowLines.value, currentWrapped.value));

/** 歌词区域宽度变化会改变折行结果，需要重新测量 */
const lyricBox = ref<HTMLElement | null>(null);
useResizeObserver(lyricBox, () => measureCurrentLine());

/** 换行内容或字号变化后重新测量折行状态 */
watch(
  [windowLines, lyricFontSize],
  async () => {
    await nextTick();
    measureCurrentLine();
  },
  { immediate: true },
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
                    role="link"
                    data-player-artist
                    class="min-w-0 cursor-pointer truncate text-sm leading-5 text-cover/65 transition-colors hover:text-cover active:text-cover"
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
            ref="lyricBox"
            type="button"
            class="relative mt-1 flex w-full shrink-0 flex-col items-center justify-center overflow-hidden text-center"
            :style="{ height: `${lyricWindowHeight}px` }"
            @click="emit('open-lyric')"
          >
            <template v-if="hasLyric">
              <div
                :key="`lyric-roll-${currentIndex}`"
                class="s-lyric-roll flex w-full min-w-0 flex-col items-center"
              >
                <span
                  v-for="line in renderedLines"
                  :key="line.key"
                  :ref="(el) => bindCurrentLine(el as Element | null, line.isCurrent)"
                  class="w-full min-w-0 max-w-full bg-clip-text text-transparent"
                  :class="[
                    line.isCurrent
                      ? 'line-clamp-2 whitespace-pre-wrap break-words font-semibold'
                      : 'block truncate',
                    line.isEdge ? 'opacity-45 blur-[2px]' : '',
                  ]"
                  :style="{
                    minHeight: `${lyricLineHeight}px`,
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
