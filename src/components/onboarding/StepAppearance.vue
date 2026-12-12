<script setup lang="ts">
import type { Component } from "vue";
import { useThemeStore } from "@/stores/theme";
import type { ThemeMode } from "@/types/theme";
import IconLucideSun from "~icons/lucide/sun";
import IconLucideMoon from "~icons/lucide/moon";
import IconLucideMonitor from "~icons/lucide/monitor";
import IconLucideCheck from "~icons/lucide/check";
import IconLucideChevronLeft from "~icons/lucide/chevron-left";
import IconLucideArrowRight from "~icons/lucide/arrow-right";

const { t } = useI18n();
const emit = defineEmits<{ (e: "next"): void; (e: "back"): void; (e: "skip"): void }>();
const theme = useThemeStore();

const MODES: { value: ThemeMode; icon: Component }[] = [
  { value: "light", icon: IconLucideSun },
  { value: "dark", icon: IconLucideMoon },
  { value: "system", icon: IconLucideMonitor },
];
</script>

<template>
  <div class="flex h-full w-full flex-col">
    <div class="mb-8 flex shrink-0 flex-col items-center text-center">
      <h2 class="mb-2 text-2xl font-bold">{{ t("onboarding.appearance.title") }}</h2>
      <p class="leading-relaxed text-on-surface-variant/70">
        {{ t("onboarding.appearance.subtitle") }}
      </p>
    </div>

    <div class="grid grid-cols-3 gap-3">
      <button
        v-for="mode in MODES"
        :key="mode.value"
        type="button"
        class="relative flex flex-col items-center gap-2 rounded-xl border border-solid px-3 py-5 transition-colors duration-200"
        :class="
          theme.mode === mode.value
            ? 'border-primary bg-primary/10'
            : 'border-primary/10 bg-on-surface/4 hover:bg-on-surface/8'
        "
        @click="theme.mode = mode.value"
      >
        <component :is="mode.icon" class="size-6" />
        <span class="text-sm">{{ t(`settings.themeMode.${mode.value}`) }}</span>
        <IconLucideCheck
          v-if="theme.mode === mode.value"
          class="absolute right-2 top-2 size-3.5 text-primary"
        />
      </button>
    </div>

    <p class="mt-4 text-center text-xs text-on-surface-variant/50">
      {{ t("onboarding.appearance.hint") }}
    </p>

    <div class="mt-auto flex shrink-0 items-center gap-3 pt-8">
      <SButton variant="ghost" round @click="emit('back')">
        <template #icon><IconLucideChevronLeft /></template>
        {{ t("onboarding.back") }}
      </SButton>
      <div class="flex-1" />
      <SButton variant="tertiary" round @click="emit('skip')">{{ t("onboarding.skip") }}</SButton>
      <SButton type="primary" round @click="emit('next')">
        {{ t("onboarding.next") }}
        <template #icon><IconLucideArrowRight /></template>
      </SButton>
    </div>
  </div>
</template>
