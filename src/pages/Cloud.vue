<script setup lang="ts">
defineOptions({ name: "Cloud" });

import type { PlaybackContext } from "@shared/types/player";
import type { DropdownMenuItem } from "@/components/ui/SDropdownMenu.vue";
import { can } from "@/platform/capabilities";
import { useUserStore } from "@/stores/user";
import SongList from "@/components/list/SongList.vue";
import { useBatchToggle } from "@/composables/useBatchToggle";
import { formatFileSize } from "@/utils/format";
import * as player from "@/core/player";
import IconLucideRefreshCw from "~icons/lucide/refresh-cw";
import IconLucideListChecks from "~icons/lucide/list-checks";
import IconLucideCloud from "~icons/lucide/cloud";
import IconLucideHardDrive from "~icons/lucide/hard-drive";
import IconLucideCloudUpload from "~icons/lucide/cloud-upload";

const { t } = useI18n();
const user = useUserStore();

/** 云盘数据能力（列表、删除、歌曲纠错），移动端同样走网易云 weapi */
const cloudDriveAvailable = can("cloudDrive");

/** 云盘上传能力，移动端缺少原生二进制上传通道 */
const cloudUploadAvailable = can("cloudUpload");

const playbackContext = computed<PlaybackContext>(() => ({
  originId: "cloud",
  originType: "page",
  originName: t("cloud.title"),
}));

/** 上传弹窗 */
const uploadDialogOpen = ref(false);

const searchQuery = ref("");

/** 已用容量百分比 */
const usagePercent = computed(() => {
  if (user.cloudMaxSize <= 0) return 0;
  return Math.min(100, Math.round((user.cloudSize / user.cloudMaxSize) * 100));
});

const usageText = computed(() => {
  if (user.cloudMaxSize <= 0) return "";
  return `${formatFileSize(user.cloudSize)} / ${formatFileSize(user.cloudMaxSize)}`;
});

/** 当前曲目数 */
const trackCount = computed(() => user.cloudCount || user.cloudTracks.length);

const handlePlayAll = (): void => {
  if (user.cloudTracks.length === 0) return;
  player.playFrom(user.cloudTracks, { context: playbackContext.value });
};

const songListRef = shallowRef<InstanceType<typeof SongList> | null>(null);

const moreMenuItems = computed<DropdownMenuItem[]>(() => [
  { key: "refresh", label: t("common.refreshCache"), icon: markRaw(IconLucideRefreshCw) },
]);

/** 顶栏批量管理按钮：进入 / 退出多选 */
const { batchActive, toggleBatch } = useBatchToggle(songListRef);

const handleMoreMenu = (key: string): void => {
  if (key === "refresh") user.ensureCloud(true);
};

watch(
  () => user.isLoggedIn,
  (loggedIn) => {
    if (loggedIn) user.ensureCloud();
  },
  { immediate: true },
);
</script>

<template>
  <div class="s-safe-page flex flex-col h-full">
    <!-- 顶栏 -->
    <div v-if="cloudDriveAvailable" class="shrink-0 px-5 pb-2 lt-compact:px-4">
      <div class="flex items-center justify-between mt-2 mb-4">
        <div
          class="flex items-baseline gap-4 min-w-0 lt-compact:flex-col lt-compact:items-start lt-compact:gap-1"
        >
          <h1 class="text-3xl font-bold text-on-surface shrink-0 text-balance lt-compact:text-2xl">
            {{ t("cloud.title") }}
          </h1>
          <div
            v-if="user.isLoggedIn && trackCount > 0"
            class="flex items-center gap-4 text-sm text-on-surface-variant/50 truncate"
          >
            <span class="flex items-center gap-1">
              <IconLucideCloud class="size-3.5" />
              {{ t("common.totalSongs", { count: trackCount }) }}
            </span>
            <span v-if="usageText" class="flex items-center gap-2 min-w-0">
              <IconLucideHardDrive class="size-3.5 shrink-0" />
              <span
                class="relative h-1.5 w-20 rounded-full bg-on-surface/10 overflow-hidden shrink-0"
              >
                <span
                  class="absolute inset-y-0 left-0 bg-primary rounded-full transition-[width] duration-300"
                  :style="{ width: `${usagePercent}%` }"
                />
              </span>
              <span class="text-xs truncate">{{ usageText }}</span>
            </span>
          </div>
        </div>
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <SButton
            type="primary"
            variant="secondary"
            round
            :disabled="user.cloudTracks.length === 0"
            @click="handlePlayAll"
          >
            <template #icon>
              <IconLucidePlay />
            </template>
            <span class="lt-compact:sr-only">{{ t("common.playAll") }}</span>
          </SButton>
          <SButton
            v-if="cloudUploadAvailable"
            variant="secondary"
            round
            :disabled="!user.isLoggedIn"
            @click="uploadDialogOpen = true"
          >
            <template #icon>
              <IconLucideCloudUpload />
            </template>
            <span class="lt-compact:sr-only">{{ t("cloud.upload.button") }}</span>
          </SButton>
          <span v-else class="text-xs text-on-surface-variant/40">
            {{ t("cloud.upload.unavailable") }}
          </span>
          <SButton
            data-batch-toggle
            variant="secondary"
            circle
            :type="batchActive ? 'primary' : 'default'"
            :aria-pressed="batchActive"
            :title="batchActive ? t('songList.batch.exitSelection') : t('songList.batch.manage')"
            :aria-label="
              batchActive ? t('songList.batch.exitSelection') : t('songList.batch.manage')
            "
            :disabled="!user.isLoggedIn"
            @click="toggleBatch"
          >
            <template #icon>
              <IconLucideListChecks />
            </template>
          </SButton>
          <SDropdownMenu :items="moreMenuItems" align="start" @select="handleMoreMenu">
            <template #trigger>
              <SButton variant="secondary" circle :disabled="!user.isLoggedIn">
                <template #icon>
                  <IconLucideEllipsis />
                </template>
              </SButton>
            </template>
          </SDropdownMenu>
        </div>
        <SInput
          v-model="searchQuery"
          :placeholder="t('common.search')"
          clearable
          round
          class="w-40 focus-within:w-56 lt-compact:w-0 lt-compact:min-w-0 lt-compact:flex-1 lt-compact:max-w-40"
          data-search-input
        >
          <template #prefix>
            <IconLucideSearch class="size-4 text-on-surface-variant/40 shrink-0" />
          </template>
        </SInput>
      </div>
    </div>
    <!-- 列表 -->
    <Transition name="fade" mode="out-in" :duration="150">
      <!-- 云盘数据能力不可用：保留页面并提示 -->
      <CapabilityUnavailable
        v-if="!cloudDriveAvailable"
        key="capability"
        :hint="t('capability.onlineHint')"
      />
      <!-- 未登录 -->
      <div v-else-if="!user.isLoggedIn" key="login" class="flex-1 flex items-center justify-center">
        <div class="text-center text-on-surface-variant/50">
          <IconLucideCloud class="size-12 mx-auto mb-3 opacity-30" />
          <div class="text-sm">{{ t("cloud.needLogin") }}</div>
        </div>
      </div>
      <!-- 列表 -->
      <div v-else-if="user.cloudTracks.length > 0" key="list" class="flex-1 min-h-0">
        <SongList
          ref="songListRef"
          :items="user.cloudTracks"
          :search-query="searchQuery"
          :playback-context="playbackContext"
          source="netease"
          collection-type="cloud"
          sort-key="cloud"
          enable-sort
        />
      </div>
      <!-- 加载中 -->
      <div
        v-else-if="user.cloudLoading"
        key="loading"
        class="flex-1 flex items-center justify-center"
      >
        <div class="text-center text-on-surface-variant/60">
          <SLoading class="text-4xl text-primary/70 mb-4 mx-auto block" />
          <div class="text-sm">{{ t("common.loading") }}</div>
        </div>
      </div>
      <!-- 空 -->
      <div v-else key="empty" class="flex-1 flex items-center justify-center">
        <div class="text-center text-on-surface-variant/50">
          <IconLucideCloud class="size-12 mx-auto mb-3 opacity-30" />
          <div class="text-sm">{{ t("cloud.empty") }}</div>
        </div>
      </div>
    </Transition>
    <CloudUploadDialog v-model:open="uploadDialogOpen" />
  </div>
</template>
