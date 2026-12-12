<script setup lang="ts">
import { describeStorageDir, isTreeUri } from "@/platform/android/core/storage-dir";

defineOptions({ inheritAttrs: false });

const dirs = defineModel<string[]>({ required: true });

const { t } = useI18n();

const open = ref(false);

/** 目录地址 → 展示名，树 uri 需要异步翻译成目录名 */
const names = ref<Record<string, string>>({});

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
 * 解析目录展示名，SAF 树 uri 交给存储层换成系统给出的目录名
 * @param dir - 目录路径或树 uri
 */
const resolveName = async (dir: string): Promise<void> => {
  if (!isTreeUri(dir)) {
    names.value = { ...names.value, [dir]: folderName(dir) };
    return;
  }
  const described = await describeStorageDir(dir);
  if (disposed) return;
  names.value = { ...names.value, [dir]: described.name };
};

/** 批量解析当前目录的展示名，只处理尚无缓存的部分 */
const resolveNames = async (): Promise<void> => {
  for (const dir of dirs.value) {
    if (names.value[dir]) continue;
    await resolveName(dir);
  }
};

/**
 * 取目录展示名，未解析完时先用末段占位
 * @param dir - 目录路径或树 uri
 * @returns 展示名称
 */
const labelOf = (dir: string): string => names.value[dir] ?? folderName(dir);

/** 添加所选歌词目录，并保留用户指定的顺序 */
const choose = async () => {
  const dir = await window.api.lyrics.pickLyricRepoDir();
  if (!dir || dirs.value.includes(dir)) return;
  dirs.value = [...dirs.value, dir];
};

/**
 * 从歌词库移除目录
 * @param dir - 要移除的目录路径
 */
const remove = (dir: string) => {
  dirs.value = dirs.value.filter((item) => item !== dir);
};

watch(open, (value) => {
  if (value) void resolveNames();
});

watch(
  dirs,
  () => {
    void resolveNames();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  disposed = true;
});
</script>

<template>
  <SButton type="primary" variant="secondary" size="small" @click="open = true">
    {{ t("common.configure") }}
  </SButton>
  <SDialog
    v-model:open="open"
    :title="t('settings.localLyricRepoDirs.label')"
    :description="t('settings.localLyricRepoDirs.description')"
    width="480px"
  >
    <div class="flex flex-col gap-2">
      <div
        v-for="dir in dirs"
        :key="dir"
        class="flex items-center gap-3 rounded-lg bg-on-surface/4 px-3 py-2"
      >
        <IconLucideFolderOpen class="size-4 shrink-0 text-on-surface-variant" />
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm text-on-surface">{{ labelOf(dir) }}</div>
          <div v-if="!isTreeUri(dir)" class="truncate text-xs text-on-surface-variant/60">
            {{ dir }}
          </div>
        </div>
        <SButton
          variant="ghost"
          size="small"
          :title="t('settings.localLyricRepoDirs.clear')"
          @click="remove(dir)"
        >
          <template #icon><IconLucideTrash /></template>
        </SButton>
      </div>

      <div v-if="dirs.length === 0" class="py-6 text-center text-sm text-on-surface-variant/50">
        {{ t("settings.localLyricRepoDirs.unset") }}
      </div>

      <SButton variant="secondary" block @click="choose">
        <template #icon><IconLucideFolderPlus /></template>
        {{ t("settings.localLyricRepoDirs.choose") }}
      </SButton>
    </div>
  </SDialog>
</template>
