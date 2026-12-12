<script setup lang="ts">
import type { Track } from "@shared/types/player";
import type { QualityLevel } from "@/utils/quality";
import { getQualityFullLabel, getQualityLevel, isQualityLevel } from "@/utils/quality";
import { buildDownloadQualityItems } from "@/composables/useDownload";

/**
 * 下载音质选择卡片
 *
 * 由下载按钮打开，选中一项后立即下发下载并关闭
 */
const props = defineProps<{
  /** 打开状态（v-model:open） */
  open: boolean;
  /** 待下载的歌曲，为空时不展示当前音质 */
  track: Track | null;
}>();

const emit = defineEmits<{
  "update:open": [open: boolean];
  /** 选定的音质，空串表示跟随设置里的默认音质 */
  select: [quality: QualityLevel | ""];
}>();

const { t } = useI18n();

/** 音质选项：首项「跟随默认」，其后为具体档位 */
const qualityItems = computed(() => buildDownloadQualityItems(t("download.qualityDefault")));

/** 当前曲目的音质档位，用于给对应选项打标 */
const currentLevel = computed(() =>
  props.track?.quality ? getQualityLevel(props.track.quality) : "",
);

/** 当前音质完整文案，缺少音质信息时为空 */
const currentQualityLabel = computed(() =>
  props.track?.quality ? getQualityFullLabel(props.track.quality) : "",
);

/**
 * 选项在 DOM 上的标识，空音质记为 default，便于真机断言按属性定位
 * @param key - 选项键
 * @returns 用于 data 属性的标识
 */
const optionKey = (key: string): string => key || "default";

/**
 * 选中音质后立即加入下载队列并关闭弹窗
 * @param key - 选项键，空串表示跟随设置
 */
const onSelect = (key: string): void => {
  emit("select", isQualityLevel(key) ? key : "");
  emit("update:open", false);
};
</script>

<template>
  <SDialog
    :open="open"
    :title="t('download.qualityDialogTitle')"
    :description="t('download.qualityDialogDescription')"
    cover
    width="360px"
    @update:open="emit('update:open', $event)"
  >
    <div data-download-quality-dialog class="flex flex-col gap-1.5">
      <div v-if="currentQualityLabel" class="pb-0.5 text-xs text-cover/50">
        {{ t("download.qualityCurrent", { quality: currentQualityLabel }) }}
      </div>
      <button
        v-for="item in qualityItems"
        :key="optionKey(item.key)"
        type="button"
        :data-download-quality="optionKey(item.key)"
        class="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-solid border-white/10 bg-white/5 px-3.5 text-left text-sm text-cover transition-colors duration-150 hover:bg-white/10 active:bg-white/15"
        @click="onSelect(item.key)"
      >
        <span class="font-medium">{{ item.label }}</span>
        <STag v-if="item.key === currentLevel" type="cover" size="tiny">
          {{ t("download.qualityCurrentTag") }}
        </STag>
        <span v-else-if="!item.key" class="text-xs text-cover/45">
          {{ t("download.qualityFollowHint") }}
        </span>
      </button>
    </div>
    <template #footer="{ close }">
      <SButton type="cover" variant="text" @click="close()">{{ t("common.cancel") }}</SButton>
    </template>
  </SDialog>
</template>
