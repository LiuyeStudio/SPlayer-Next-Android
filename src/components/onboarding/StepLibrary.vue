<script setup lang="ts">
import { useLibraryStore } from "@/stores/library";
import { describeStorageDir, isTreeUri } from "@/platform/android/core/storage-dir";
import { toast } from "@/composables/useToast";
import { ErrorCode } from "@shared/types/errors";
import IconLucideFolderOpen from "~icons/lucide/folder-open";
import IconLucidePlus from "~icons/lucide/plus";
import IconLucideX from "~icons/lucide/x";
import IconLucideSearch from "~icons/lucide/search";
import IconLucideChevronLeft from "~icons/lucide/chevron-left";
import IconLucideArrowRight from "~icons/lucide/arrow-right";

const { t } = useI18n();
const emit = defineEmits<{ (e: "next"): void; (e: "back"): void; (e: "skip"): void }>();
const libraryStore = useLibraryStore();

/** 目录地址 → 展示名，树 uri 需要异步翻译成目录名 */
const labels = ref<Record<string, string>>({});

/** 组件是否已卸载，异步解析回来的结果不再回填 */
let disposed = false;

/**
 * 提取普通路径的末段作为展示名
 * @param dir - 目录路径
 * @returns 展示名称
 */
const folderName = (dir: string): string => {
  const parts = dir.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] || dir;
};

/**
 * 取目录展示名，未解析完时先用末段占位
 * @param dir - 目录路径或树 uri
 * @returns 展示名称
 */
const labelOf = (dir: string): string => labels.value[dir] ?? folderName(dir);

/** 批量解析当前目录的展示名，只处理尚无缓存的部分 */
const resolveNames = async (): Promise<void> => {
  for (const dir of libraryStore.scanDirs) {
    if (labels.value[dir]) continue;
    const name = isTreeUri(dir) ? (await describeStorageDir(dir)).name : folderName(dir);
    if (disposed) return;
    labels.value = { ...labels.value, [dir]: name };
  }
};

onBeforeUnmount(() => {
  disposed = true;
});

watch(
  () => libraryStore.scanDirs,
  () => {
    void resolveNames();
  },
  { immediate: true },
);

/** 添加扫描目录，目录选择由主进程弹出 */
const addFolder = async (): Promise<void> => {
  const res = await libraryStore.addScanDir();
  if (res.success) {
    await resolveNames();
    return;
  }
  if (res.error === ErrorCode.SCAN_DIR_EXISTS) {
    toast.warning(t("library.folderExists"));
  } else if (res.error === ErrorCode.SCAN_DIR_NESTED) {
    toast.warning(t("library.nestedHint"));
  } else if (res.error !== ErrorCode.SCAN_DIR_NOT_SELECTED && res.error) {
    toast.error(res.error);
  }
};

/**
 * 移除一个已选目录
 * @param dir - 目录绝对路径
 */
const removeFolder = async (dir: string): Promise<void> => {
  await libraryStore.removeScanDir(dir);
};

/** 用户明确要求后才开始首次全量扫描 */
const startScan = async (): Promise<void> => {
  if (libraryStore.scanning || libraryStore.scanDirs.length === 0) return;
  await libraryStore.startScan(false);
};

onMounted(() => {
  // 只读取已有目录，不触发扫描
  if (!libraryStore.initialized) void libraryStore.load();
  void resolveNames();
});
</script>

<template>
  <div class="flex h-full w-full flex-col">
    <div class="mb-6 flex shrink-0 flex-col items-center text-center">
      <h2 class="mb-2 text-2xl font-bold">{{ t("onboarding.library.title") }}</h2>
      <p class="leading-relaxed text-on-surface-variant/70">
        {{ t("onboarding.library.subtitle") }}
      </p>
    </div>

    <div
      class="flex min-h-0 flex-1 flex-col rounded-xl border border-solid border-primary/10 bg-on-surface/4 px-4 py-3"
    >
      <div class="mb-2 flex shrink-0 items-center gap-2">
        <IconLucideFolderOpen class="size-4 text-primary" />
        <span class="text-sm font-medium">{{ t("onboarding.library.dirs") }}</span>
        <SButton
          variant="tertiary"
          round
          size="tiny"
          class="ml-auto"
          :disabled="libraryStore.scanning"
          @click="addFolder"
        >
          <template #icon><IconLucidePlus /></template>
          {{ t("onboarding.library.add") }}
        </SButton>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <p
          v-if="libraryStore.scanDirs.length === 0"
          class="py-6 text-center text-xs text-on-surface-variant/50"
        >
          {{ t("onboarding.library.noDirHint") }}
        </p>
        <div
          v-for="dir in libraryStore.scanDirs"
          :key="dir"
          class="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-on-surface/8"
        >
          <span class="min-w-0 flex-1 truncate text-xs" :title="labelOf(dir)">
            {{ labelOf(dir) }}
          </span>
          <SButton
            variant="ghost"
            circle
            size="tiny"
            :disabled="libraryStore.scanning"
            :title="t('onboarding.library.remove')"
            @click="removeFolder(dir)"
          >
            <template #icon><IconLucideX /></template>
          </SButton>
        </div>
      </div>
    </div>

    <div class="mt-4 flex shrink-0 items-center gap-3">
      <SButton
        class="shrink-0"
        type="primary"
        circle
        :size="40"
        :icon-size="18"
        :disabled="libraryStore.scanning || libraryStore.scanDirs.length === 0"
        :loading="libraryStore.scanning"
        :title="t('onboarding.library.scan')"
        :aria-label="t('onboarding.library.scan')"
        @click="startScan"
      >
        <template #icon><IconLucideSearch /></template>
      </SButton>
      <span class="text-xs leading-relaxed text-on-surface-variant/50">
        {{
          libraryStore.scanDirs.length === 0
            ? t("onboarding.library.noDirHint")
            : t("onboarding.library.scanHint")
        }}
      </span>
    </div>

    <div class="mt-auto flex shrink-0 items-center gap-3 pt-8">
      <SButton variant="ghost" round @click="emit('back')">
        <template #icon><IconLucideChevronLeft /></template>
        {{ t("onboarding.back") }}
      </SButton>
      <div class="flex-1" />
      <SButton variant="tertiary" round @click="emit('skip')">{{ t("onboarding.skip") }}</SButton>
      <SButton type="primary" round :disabled="libraryStore.scanning" @click="emit('next')">
        {{ t("onboarding.next") }}
        <template #icon><IconLucideArrowRight /></template>
      </SButton>
    </div>
  </div>
</template>
