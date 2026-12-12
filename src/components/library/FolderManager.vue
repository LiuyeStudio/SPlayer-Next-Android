<script setup lang="ts">
import { useLibraryStore } from "@/stores/library";
import {
  listScanDirEntries,
  removeScanDirEntry,
  type ScanDirEntry,
} from "@/platform/android/adapters/libraryIndex";
import { ErrorCode } from "@shared/types/errors";
import { toast } from "@/composables/useToast";
import IconLucideFolder from "~icons/lucide/folder";
import IconLucideFolderPlus from "~icons/lucide/folder-plus";
import IconLucideTrash2 from "~icons/lucide/trash-2";

const PAGE_SIZE = 60;

const { t } = useI18n();
const libraryStore = useLibraryStore();

const emit = defineEmits<{
  (e: "added"): void;
  (e: "removed", dir: string): void;
}>();

/** 目录条目，标签由存储层解析后返回，渲染时不再发异步请求 */
const entries = ref<ScanDirEntry[]>([]);
const visibleCount = ref(PAGE_SIZE);
const loading = ref(false);
const adding = ref(false);
const removing = ref(false);
const removingEntry = ref<ScanDirEntry | null>(null);
const removeConfirmOpen = ref(false);
const moreRef = ref<HTMLElement | null>(null);

const visibleEntries = computed(() => entries.value.slice(0, visibleCount.value));
const hasMore = computed(() => visibleCount.value < entries.value.length);

/** 拉取目录条目列表，条目很多时只渲染首屏 */
const loadEntries = async (): Promise<void> => {
  loading.value = true;
  try {
    entries.value = await listScanDirEntries();
    visibleCount.value = PAGE_SIZE;
  } finally {
    loading.value = false;
  }
};

/** 追加渲染下一批条目 */
const loadMore = (): void => {
  if (!hasMore.value) return;
  visibleCount.value += PAGE_SIZE;
};

useIntersectionObserver(
  moreRef,
  ([entry]) => {
    if (entry?.isIntersecting) loadMore();
  },
  { rootMargin: "120px" },
);

/** 弹出系统目录选择器并把所选目录加入曲库 */
const handleAdd = async (): Promise<void> => {
  if (adding.value) return;
  adding.value = true;
  try {
    const res = await libraryStore.addScanDir();
    if (res.success) {
      emit("added");
      await loadEntries();
    } else if (res.error === ErrorCode.SCAN_DIR_EXISTS) {
      toast.warning(t("library.folderExists"));
    } else if (res.error === ErrorCode.SCAN_DIR_NESTED) {
      toast.warning(t("library.nestedHint"));
    } else if (res.error !== ErrorCode.SCAN_DIR_NOT_SELECTED && res.error) {
      toast.error(res.error);
    }
  } finally {
    adding.value = false;
  }
};

/**
 * 打开移除确认弹窗
 * @param entry - 要移除的目录条目
 */
const confirmRemove = (entry: ScanDirEntry): void => {
  removingEntry.value = entry;
  removeConfirmOpen.value = true;
};

/** 移除所选目录条目，根目录整体移除，子目录只排除该层 */
const handleRemove = async (): Promise<void> => {
  const entry = removingEntry.value;
  if (!entry || removing.value) return;
  removing.value = true;
  try {
    if (entry.dir === "") {
      await libraryStore.removeScanDir(entry.root);
    } else {
      await removeScanDirEntry(entry);
      await libraryStore.load();
    }
    removeConfirmOpen.value = false;
    emit("removed", entry.root);
    await loadEntries();
  } finally {
    removing.value = false;
  }
};

/** 进入时同步后端目录列表与树目录条目 */
onMounted(() => {
  if (!libraryStore.initialized) void libraryStore.load();
  void loadEntries();
});
</script>

<template>
  <div class="flex min-h-0 h-full flex-col gap-2">
    <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain">
      <div
        v-for="entry in visibleEntries"
        :key="entry.id"
        v-memo="[entry.id, entry.label]"
        class="flex h-14 shrink-0 items-center gap-3 rounded-lg bg-on-surface/4 px-3 lt-compact:px-2.5"
      >
        <IconLucideFolder class="size-4 shrink-0 text-on-surface-variant lt-compact:size-5" />
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm text-on-surface">{{ entry.label }}</div>
        </div>
        <SButton
          variant="ghost"
          size="small"
          class="lt-compact:size-11 lt-compact:shrink-0"
          :disabled="removing"
          @click="confirmRemove(entry)"
        >
          <template #icon><IconLucideTrash2 /></template>
        </SButton>
      </div>

      <div v-if="hasMore" ref="moreRef" class="flex shrink-0 justify-center py-1">
        <SButton variant="ghost" size="small" @click="loadMore">
          {{ t("library.loadMore") }}
        </SButton>
      </div>

      <div
        v-if="entries.length === 0 && !loading"
        class="py-6 text-center text-sm text-on-surface-variant/50"
      >
        {{ t("library.emptyHint") }}
      </div>
    </div>

    <SButton class="mt-1 shrink-0" variant="secondary" :loading="adding" block @click="handleAdd">
      <template #icon><IconLucideFolderPlus /></template>
      {{ t("library.addFolder") }}
    </SButton>

    <SDialog v-model:open="removeConfirmOpen" :title="t('library.removeFolder')">
      <template #default>
        <p class="text-sm text-on-surface-variant">{{ t("library.removeFolderConfirm") }}</p>
        <p class="mt-2 text-xs break-all text-on-surface-variant/60">
          {{ removingEntry?.label }}
        </p>
      </template>
      <template #footer="{ close }">
        <SButton variant="secondary" @click="close">
          {{ t("common.cancel") }}
        </SButton>
        <SButton type="error" :loading="removing" @click="handleRemove">
          {{ t("common.confirm") }}
        </SButton>
      </template>
    </SDialog>
  </div>
</template>
