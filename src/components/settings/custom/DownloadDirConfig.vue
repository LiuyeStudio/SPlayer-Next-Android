<script setup lang="ts">
import IconLucideFolderOpen from "~icons/lucide/folder-open";
import IconLucideRotateCcw from "~icons/lucide/rotate-ccw";
import {
  describeStorageDir,
  isMediaStoreRoot,
  isTreeUri,
  openStorageTarget,
} from "@/platform/android/core/storage-dir";

defineOptions({ inheritAttrs: false });

const { t } = useI18n();

/** 下载目录原始值，可能是 SAF 目录树、MediaStore 伪根或普通路径 */
const dir = ref("");
/** 用户可读的目录展示路径 */
const dirText = ref("");
/** 是否正在切换目录，切换期间禁用按钮防重复点击 */
const pending = ref(false);
/** 公共媒体目录没有可打开的地址，此时隐藏打开按钮 */
const canOpenDir = computed(() => Boolean(dir.value) && !isMediaStoreRoot(dir.value));

/**
 * 更新目录原始值并解析展示路径
 * @param next - 新的目录地址
 */
const applyDir = async (next: string): Promise<void> => {
  dir.value = next;
  dirText.value = next ? (await describeStorageDir(next)).displayPath : "";
};

/** 读取当前下载目录 */
const load = async (): Promise<void> => {
  await applyDir(await window.api.download.getDir());
};

/** 拉起系统目录选择器切换下载目录 */
const change = async (): Promise<void> => {
  if (pending.value) return;
  pending.value = true;
  try {
    const result = await window.api.download.pickDir();
    if (result.ok) await applyDir(result.dir);
  } finally {
    pending.value = false;
  }
};

/** 恢复默认下载目录 */
const reset = async (): Promise<void> => {
  if (pending.value) return;
  pending.value = true;
  try {
    await applyDir(await window.api.download.resetDir());
  } finally {
    pending.value = false;
  }
};

/** 在文件管理器里打开下载目录，SAF 目录树交给系统文档界面 */
const openDir = (): void => {
  if (!canOpenDir.value) return;
  if (isTreeUri(dir.value)) void openStorageTarget(dir.value);
  else void window.api.system.showInExplorer(dir.value);
};

onMounted(load);
</script>

<template>
  <div
    class="flex items-center justify-between gap-4 rounded-xl border border-solid border-outline-variant/15 bg-surface-panel px-4 py-3.5"
  >
    <div class="min-w-0 flex-1">
      <div class="text-base">{{ t("settings.downloadDir.label") }}</div>
      <div
        class="mt-0.5 truncate font-mono text-sm text-on-surface-variant/70"
        :title="dirText || dir"
      >
        {{ dirText || "—" }}
      </div>
    </div>
    <div class="shrink-0 flex items-center gap-2">
      <SButton
        v-if="canOpenDir"
        variant="ghost"
        circle
        :title="t('settings.cacheDir.open')"
        @click="openDir"
      >
        <template #icon><IconLucideFolderOpen /></template>
      </SButton>
      <SButton variant="ghost" circle :disabled="pending" :title="t('common.reset')" @click="reset">
        <template #icon><IconLucideRotateCcw /></template>
      </SButton>
      <SButton variant="secondary" :disabled="pending" @click="change">
        {{ t("settings.downloadDir.change") }}
      </SButton>
    </div>
  </div>
</template>
