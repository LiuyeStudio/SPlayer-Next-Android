<script setup lang="ts">
import { applyStoredUiZoom, applyUiZoom, DEFAULT_UI_ZOOM } from "@/platform/android/app-zoom";

const value = ref(DEFAULT_UI_ZOOM);

/**
 * 保存并应用缩放
 * @param next - 目标百分比
 */
const applyZoom = (next: number): void => {
  value.value = next;
  applyUiZoom(next);
  void window.api.config.set("system.uiZoom", next).catch(() => undefined);
};

onMounted(async () => {
  value.value = await applyStoredUiZoom();
});
</script>

<template>
  <div class="flex items-center gap-3">
    <SSlider
      :model-value="value"
      :min="80"
      :max="140"
      :step="5"
      class="flex-1"
      @update:model-value="applyZoom"
    />
    <span class="w-12 shrink-0 text-right text-sm tabular-nums text-on-surface-variant">
      {{ value }}%
    </span>
  </div>
</template>
