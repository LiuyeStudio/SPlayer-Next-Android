<script setup lang="ts">
/** 能力不可用提示的 props */
const props = defineProps<{
  /** 标题，缺省使用通用「当前设备不支持该功能」 */
  title?: string;
  /** 补充说明，缺省不显示 */
  hint?: string;
}>();

const { t } = useI18n();

const titleText = computed(() => props.title ?? t("capability.unavailableTitle"));
</script>

<template>
  <div
    class="s-page-scroll flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6"
  >
    <div class="max-w-sm text-center">
      <IconLucideCircleOff class="mx-auto mb-4 size-12 opacity-20" />
      <div class="text-base font-medium text-on-surface-variant/70">{{ titleText }}</div>
      <p v-if="hint" class="mt-2 text-sm leading-relaxed text-on-surface-variant/50">
        {{ hint }}
      </p>
      <slot />
    </div>
  </div>
</template>
