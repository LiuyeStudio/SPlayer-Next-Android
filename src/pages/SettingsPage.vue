<script setup lang="ts">
import SettingsContent from "@/components/settings/SettingsContent.vue";
import { useSettingsDialog } from "@/settings/useSettingsDialog";

const route = useRoute();
const settingsDialog = useSettingsDialog();

// SettingsContent 在 setup 期读取一次初始分类，必须提前写入
if (typeof route.query.category === "string")
  settingsDialog.initialCategory.value = route.query.category;
if (typeof route.query.highlight === "string")
  settingsDialog.initialHighlight.value = route.query.highlight;
</script>

<template>
  <div class="s-safe-page flex h-full flex-col">
    <div class="min-h-0 flex-1 overflow-hidden lt-compact:pb-0">
      <SettingsContent />
    </div>
  </div>
</template>
