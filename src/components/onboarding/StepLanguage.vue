<script setup lang="ts">
import { LOCALES, type LocaleCode } from "@shared/types/settings";
import { useSettingsStore } from "@/stores/settings";
import IconLucideCheck from "~icons/lucide/check";
import IconLucideArrowRight from "~icons/lucide/arrow-right";

const { t } = useI18n();
const emit = defineEmits<{ (e: "next"): void }>();
const settings = useSettingsStore();

/**
 * 切换界面语言
 *
 * 只改 settings.locale，i18n 与主进程同步由启动层的 watcher 统一处理
 * @param locale - 目标语言
 */
const choose = (locale: LocaleCode): void => {
  settings.locale = locale;
};
</script>

<template>
  <div class="flex h-full w-full flex-col">
    <div class="mb-8 flex shrink-0 flex-col items-center text-center">
      <SLogo :size="64" class="mb-5" />
      <h2 class="mb-2 text-2xl font-bold">{{ t("onboarding.language.title") }}</h2>
      <p class="leading-relaxed text-on-surface-variant/70">
        {{ t("onboarding.language.subtitle") }}
      </p>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <button
        v-for="locale in LOCALES"
        :key="locale.value"
        type="button"
        class="relative flex flex-col items-start gap-1 rounded-xl border border-solid px-5 py-4 text-left transition-colors duration-200"
        :class="
          settings.locale === locale.value
            ? 'border-primary bg-primary/10'
            : 'border-primary/10 bg-on-surface/4 hover:bg-on-surface/8'
        "
        @click="choose(locale.value)"
      >
        <span class="text-base font-medium">{{ locale.label }}</span>
        <span class="text-xs text-on-surface-variant/60">{{ locale.value }}</span>
        <IconLucideCheck
          v-if="settings.locale === locale.value"
          class="absolute right-3 top-3 size-4 text-primary"
        />
      </button>
    </div>

    <div class="mt-auto flex items-center justify-end pt-8">
      <SButton type="primary" round @click="emit('next')">
        {{ t("onboarding.language.start") }}
        <template #icon><IconLucideArrowRight /></template>
      </SButton>
    </div>
  </div>
</template>
