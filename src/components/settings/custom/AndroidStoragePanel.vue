<script setup lang="ts">
import { useCacheStats } from "@/composables/useCacheStats";
import { dialog } from "@/composables/useDialog";
import { toast } from "@/composables/useToast";
import { can } from "@/platform/capabilities";

defineOptions({ inheritAttrs: false });

const { t } = useI18n();
const { cacheDir, load, refresh } = useCacheStats();

/** 下载目录，接口不可用时保持为空串 */
const downloadDir = ref("");
/** 缓存清理中，避免重复触发 */
const clearing = ref(false);

/**
 * 读取下载目录
 *
 * Android 桥接尚未实现下载时返回的是失败响应而非路径，这里按字符串校验后再展示
 */
const loadDownloadDir = async (): Promise<void> => {
  const value: unknown = await window.api.download.getDir();
  downloadDir.value = typeof value === "string" ? value : "";
};

/**
 * 清理全部文件类缓存
 *
 * 歌词等数据库缓存与本地曲库不受影响，因此只清理文件目录
 */
const clearCache = async (): Promise<void> => {
  if (clearing.value) return;
  const confirmed = await dialog.confirm({
    title: t("settings.fileClearAll.confirmTitle"),
    content: t("settings.fileClearAll.confirmDesc"),
    type: "warning",
  });
  if (!confirmed) return;
  clearing.value = true;
  try {
    await window.api.cache.clearAllByKind("file");
    await refresh();
    toast.success(t("settings.androidStoragePanel.cleared"));
  } finally {
    clearing.value = false;
  }
};

/**
 * 选择下载目录
 *
 * 桥接不支持目录选择器时给出提示，避免按钮无反馈
 */
const pickDownloadDir = async (): Promise<void> => {
  const result = await window.api.download.pickDir();
  if (!result?.ok) {
    toast.info(t("settings.androidStoragePanel.downloadUnsupported"));
    return;
  }
  downloadDir.value = result.dir;
};

onMounted(() => {
  load();
  if (can("download")) void loadDownloadDir();
});
</script>

<template>
  <div
    class="flex flex-col gap-3 rounded-xl border border-solid border-outline-variant/15 bg-surface-panel px-4 py-3.5"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 flex-1">
        <div class="text-base">{{ t("settings.cacheDir.label") }}</div>
        <div class="mt-0.5 truncate font-mono text-sm text-on-surface-variant/70" :title="cacheDir">
          {{ cacheDir || "—" }}
        </div>
      </div>
      <SButton
        class="shrink-0 min-h-11"
        variant="secondary"
        :loading="clearing"
        @click="clearCache"
      >
        {{ t("settings.fileClearAll.button") }}
      </SButton>
    </div>

    <div
      v-if="can('download')"
      class="flex items-start justify-between gap-3 border-t border-t-solid border-t-outline-variant/10 pt-3"
    >
      <div class="min-w-0 flex-1">
        <div class="text-base">{{ t("settings.downloadDir.label") }}</div>
        <div
          class="mt-0.5 truncate font-mono text-sm text-on-surface-variant/70"
          :title="downloadDir"
        >
          {{ downloadDir || "—" }}
        </div>
      </div>
      <SButton class="shrink-0 min-h-11" variant="secondary" @click="pickDownloadDir">
        {{ t("settings.downloadDir.change") }}
      </SButton>
    </div>

    <div class="text-xs leading-relaxed text-on-surface-variant/60">
      {{ t("settings.androidStoragePanel.description") }}
    </div>
  </div>
</template>
