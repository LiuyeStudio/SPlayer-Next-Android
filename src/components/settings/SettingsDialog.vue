<script setup lang="ts">
import { useSettingsDialog } from "@/settings/useSettingsDialog";
import { useResponsiveLayout } from "@/composables/useResponsiveLayout";

const SettingsContent = defineAsyncComponent(() => import("./SettingsContent.vue"));

const dialog = useSettingsDialog();
const { open } = dialog;
const { t } = useI18n();

/** 窄屏改为铺满视口的页面式弹窗 */
const { isCompact } = useResponsiveLayout();

const unsubscribe = window.api.system.onOpenSettings(({ category, highlight }) => {
  dialog.show(category, highlight);
});

onBeforeUnmount(() => unsubscribe());
</script>

<template>
  <SDialog
    v-model:open="open"
    :width="isCompact ? '100%' : 'min(1024px, calc(100vw - 40px))'"
    height="75vh"
    :fullscreen="isCompact"
    destroy-on-close
  >
    <Suspense>
      <SettingsContent class="h-full" />
      <template #fallback>
        <div class="h-full flex items-center justify-center gap-2 text-on-surface-variant">
          <SLoading class="size-5 text-primary" />
          {{ t("common.loading") }}
        </div>
      </template>
    </Suspense>
  </SDialog>
</template>
