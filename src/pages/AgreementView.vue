<script setup lang="ts">
import PageTitleBar from "@/components/layout/PageTitleBar.vue";
import AgreementDocument from "@/components/agreement/AgreementDocument.vue";

const { t } = useI18n();
</script>

<template>
  <div
    class="s-safe-page flex h-screen w-screen flex-col overflow-hidden bg-app pt-[var(--safe-top)] text-on-surface"
  >
    <div class="shrink-0 px-4 pb-3 pt-2">
      <PageTitleBar :title="t('agreement.pageTitle')" fallback="/settings" />
    </div>

    <div class="flex min-h-0 flex-1 flex-col px-4 pb-4">
      <AgreementDocument />
      <p class="mt-3 shrink-0 text-xs text-on-surface-variant/50">
        {{ t("agreement.pageHint") }}
      </p>
    </div>
  </div>
</template>
