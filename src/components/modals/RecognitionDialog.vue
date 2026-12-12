<script setup lang="ts">
import type { Track } from "@shared/types/player";
import type { RecognitionCandidate } from "@shared/types/recognition";
import { songsByIds as getNeteaseSongsByIds } from "@/apis/song/netease";
import { toast } from "@/composables/useToast";
import { useRecognitionSession } from "@/composables/useRecognitionSession";
import { pageCountOf, pageSlice, type RecognitionSource } from "@/services/recognition/sources";
import { isMac } from "@/utils/config";
import * as player from "@/core/player";
import { withPicSize } from "@/utils/format/netease";
import IconLucideArrowLeft from "~icons/lucide/arrow-left";
import IconLucideAudioWaveform from "~icons/lucide/audio-waveform";
import IconLucideCheck from "~icons/lucide/check";
import IconLucideChevronLeft from "~icons/lucide/chevron-left";
import IconLucideChevronRight from "~icons/lucide/chevron-right";
import IconLucideMic from "~icons/lucide/mic";
import IconLucideMonitorSpeaker from "~icons/lucide/monitor-speaker";
import IconLucidePlay from "~icons/lucide/play";
import IconLucideSearch from "~icons/lucide/search";

const { t } = useI18n();
const router = useRouter();
const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ "update:open": [value: boolean] }>();
const session = useRecognitionSession();
const { phase, level, candidates, error, supported, source, sources } = session;

const isBusy = computed(() => ["capturing", "fingerprinting", "matching"].includes(phase.value));
/** 只有一个可用音源时不占地方，保持原来的简洁布局 */
const showSourcePicker = computed(() => sources.value.length > 1);
const pageCount = computed(() => pageCountOf(sources.value.length));

/** idle 没有文案块，高度按内容收敛，避免底部留出大片空白 */
const dialogHeight = computed(() => {
  if (!showSourcePicker.value) return "240px";
  return pageCount.value > 1 ? "min(360px, 88dvh)" : "min(320px, 88dvh)";
});
const page = ref(0);
const pageSources = computed(() => pageSlice(sources.value, page.value));
const trackCache = shallowRef(new Map<string, Track>());
const playingId = ref<string | null>(null);

/** 选中音源，卡片点击与键盘操作共用 */
const selectSource = (item: RecognitionSource): void => {
  source.value = item;
};

/**
 * 切换音源列表页码
 * @param next - 目标页码，越界时收敛到有效范围
 */
const goPage = (next: number): void => {
  page.value = Math.min(Math.max(next, 0), pageCount.value - 1);
};

watch(candidates, () => {
  trackCache.value = new Map();
  playingId.value = null;
});

watch(phase, (value) => {
  if (value === "error") {
    const code = error.value?.code ?? "unknown";
    const key =
      isMac && source.value.kind === "system" && code === "silent-input"
        ? "silent-system-mac"
        : code;
    toast.error(
      t(`recognition.error.${key}`, { source: t(`recognition.source.${source.value.kind}`) }),
    );
    session.reset();
    return;
  }
  if (value === "done" && candidates.value.length === 0) {
    toast.info(t("recognition.empty"));
    session.reset();
    return;
  }
});

watch(pageCount, (count) => {
  // 设备断开后列表变短，页码要跟着退回有效范围
  if (page.value > count - 1) page.value = count - 1;
});

watch(
  () => props.open,
  (value) => {
    if (value) {
      page.value = 0;
      session.reset();
      // 弹窗常驻不销毁，设备快照要按打开时刻重新拉一次
      void session.refreshSources();
    } else session.stop(false);
  },
);

const bars = computed(() => {
  const count = 14;
  // 保证弱信号也有明显波动
  const boosted = Math.min(1, Math.pow(level.value, 0.35) * 1.6);
  return Array.from({ length: count }, (_, index) => {
    const distance = Math.abs(index - (count - 1) / 2) / (count / 2);
    return Math.max(0.14, Math.min(1, boosted * (1 - distance * 0.55)));
  });
});

/** 获取标准歌曲对象并立即播放 */
const playCandidate = async (candidate: RecognitionCandidate): Promise<void> => {
  if (playingId.value === candidate.songId) return;
  let track = trackCache.value.get(candidate.songId);
  if (!track) {
    const [fetched] = await getNeteaseSongsByIds([Number(candidate.songId)]);
    if (!fetched) return;
    track = fetched;
    const next = new Map(trackCache.value);
    next.set(candidate.songId, fetched);
    trackCache.value = next;
  }
  playingId.value = candidate.songId;
  try {
    await player.playNow(track);
  } finally {
    playingId.value = null;
  }
};

/** 关闭弹窗并跳转到歌曲搜索 */
const searchCandidate = (candidate: RecognitionCandidate): void => {
  onOpenUpdate(false);
  void router.push({
    name: "search",
    query: { q: [candidate.title, ...candidate.artists].join(" ") },
  });
};

const onOpenUpdate = (value: boolean): void => {
  emit("update:open", value);
};

const start = (): void => {
  void session.start();
};
</script>

<template>
  <SDialog
    :open="props.open"
    :destroy-on-close="true"
    :title="t('recognition.title')"
    width="420px"
    :height="dialogHeight"
    :content-style="{ padding: '0 20px' }"
    @update:open="onOpenUpdate"
  >
    <div class="flex h-full min-h-0 flex-col">
      <!-- 只有开始识别之后才展示波形与阶段文字 -->
      <div v-if="isBusy" class="flex min-h-0 flex-1 flex-col text-center" aria-live="polite">
        <div class="flex flex-1 flex-col items-center justify-center">
          <div class="mb-3 flex h-10 shrink-0 items-center gap-1" aria-hidden="true">
            <span
              v-for="(height, index) in bars"
              :key="index"
              class="h-10 w-1 origin-center rounded-full bg-primary transition-transform duration-150"
              :style="{ transform: `scaleY(${height})` }"
            />
          </div>

          <div class="flex h-12 shrink-0 flex-col items-center">
            <p class="text-sm font-medium text-on-surface">{{ t(`recognition.phase.${phase}`) }}</p>
            <p class="mt-1 max-w-80 text-xs leading-5 text-on-surface-variant/60 text-pretty">
              {{ t(`recognition.source.${source.kind}`) }}
            </p>
          </div>
        </div>
      </div>

      <div v-else-if="phase === 'idle'" class="flex min-h-0 flex-1 flex-col">
        <div v-if="showSourcePicker" class="my-auto shrink-0">
          <div class="mb-1.5 flex items-center justify-between px-0.5">
            <span class="text-[11px] text-on-surface-variant/60">
              {{ t("recognition.sourceLabel") }}
            </span>
            <span v-if="pageCount > 1" class="text-[11px] tabular-nums text-on-surface-variant/40">
              {{ page + 1 }} / {{ pageCount }}
            </span>
          </div>

          <!-- 视口高度固定，翻页时网格不会撑大弹窗 -->
          <div :class="pageCount > 1 ? 'h-40 sm:h-[6.5rem]' : undefined">
            <div
              role="radiogroup"
              :aria-label="t('recognition.sourceLabel')"
              class="grid grid-cols-2 gap-2 sm:grid-cols-3"
            >
              <div
                v-for="item in pageSources"
                :key="item.id"
                role="radio"
                tabindex="0"
                :aria-checked="source.id === item.id"
                class="flex h-12 cursor-pointer items-center gap-2 rounded-xl border border-solid p-2.5 outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary/50"
                :class="
                  source.id === item.id
                    ? 'border-primary/60 bg-primary/10'
                    : 'border-outline-variant/25 hover:bg-on-surface/5'
                "
                @click="selectSource(item)"
                @keydown.enter.prevent="selectSource(item)"
                @keydown.space.prevent="selectSource(item)"
              >
                <component
                  :is="item.kind === 'system' ? IconLucideMonitorSpeaker : IconLucideMic"
                  class="size-4 shrink-0"
                  :class="source.id === item.id ? 'text-primary' : 'text-on-surface-variant/70'"
                />
                <div class="min-w-0 flex-1 text-left">
                  <p class="line-clamp-1 text-xs font-medium leading-4 text-on-surface">
                    {{ item.label }}
                  </p>
                  <p
                    v-if="item.deviceId"
                    class="line-clamp-1 text-[10px] leading-3 text-on-surface-variant/50"
                  >
                    {{ t("recognition.source.current") }}
                  </p>
                </div>
                <IconLucideCheck
                  v-if="source.id === item.id"
                  class="size-3.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span v-if="source.id === item.id" class="sr-only">
                  {{ t("recognition.source.selected") }}
                </span>
              </div>
            </div>
          </div>

          <div v-if="pageCount > 1" class="mt-1 flex items-center justify-center gap-1">
            <SButton
              variant="ghost"
              circle
              size="tiny"
              :disabled="page === 0"
              :aria-label="t('recognition.source.prevPage')"
              @click="goPage(page - 1)"
            >
              <template #icon><IconLucideChevronLeft /></template>
            </SButton>
            <button
              v-for="index in pageCount"
              :key="index"
              type="button"
              class="grid size-5 place-items-center rounded-full outline-none transition-colors duration-150 focus-visible:bg-on-surface/8"
              :aria-label="t('recognition.source.page', { page: index })"
              :aria-current="index - 1 === page ? 'page' : undefined"
              @click="goPage(index - 1)"
            >
              <span
                class="size-1.5 rounded-full transition-colors duration-150"
                :class="index - 1 === page ? 'bg-primary' : 'bg-on-surface/20'"
              />
            </button>
            <SButton
              variant="ghost"
              circle
              size="tiny"
              :disabled="page === pageCount - 1"
              :aria-label="t('recognition.source.nextPage')"
              @click="goPage(page + 1)"
            >
              <template #icon><IconLucideChevronRight /></template>
            </SButton>
          </div>
        </div>
      </div>

      <div v-else-if="phase === 'done'" class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        <div
          v-for="candidate in candidates"
          :key="candidate.songId"
          class="flex min-h-16 items-center gap-3 rounded-lg bg-on-surface/4 p-2 pr-3"
        >
          <SImg
            :src="withPicSize(candidate.cover, 300)"
            :alt="candidate.title"
            class="size-12 shrink-0 rounded-md outline outline-1 outline-black/10 dark:outline-white/10"
            decoding="async"
          />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-on-surface">{{ candidate.title }}</p>
            <p class="mt-0.5 truncate text-xs text-on-surface-variant/60">
              {{ candidate.artists.join(" / ") }}
            </p>
          </div>
          <SButton variant="ghost" circle @click="searchCandidate(candidate)">
            <template #icon><IconLucideSearch /></template>
          </SButton>
          <SButton
            type="primary"
            variant="tertiary"
            circle
            :loading="playingId === candidate.songId"
            @click="playCandidate(candidate)"
          >
            <template #icon><IconLucidePlay class="translate-x-0.25" /></template>
          </SButton>
        </div>
      </div>
    </div>

    <template #footer>
      <SButton
        v-if="phase === 'idle'"
        type="primary"
        size="large"
        block
        :disabled="supported === null"
        @click="start"
      >
        <template #icon><IconLucideAudioWaveform /></template>
        {{ t("recognition.start") }}
      </SButton>
      <SButton v-else-if="isBusy" variant="secondary" size="large" block @click="session.stop()">
        {{ t("recognition.cancel") }}
      </SButton>
      <SButton
        v-else-if="phase === 'done'"
        variant="secondary"
        size="large"
        block
        @click="session.reset()"
      >
        <template #icon><IconLucideArrowLeft /></template>
        {{ t("common.back") }}
      </SButton>
    </template>
  </SDialog>
</template>
