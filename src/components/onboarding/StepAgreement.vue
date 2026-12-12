<script setup lang="ts">
import AgreementDocument from "@/components/agreement/AgreementDocument.vue";
import IconFileText from "~icons/lucide/file-text";
import IconChevronLeft from "~icons/lucide/chevron-left";
import IconArrowRight from "~icons/lucide/arrow-right";
import IconLogOut from "~icons/lucide/log-out";

const { t } = useI18n();
const emit = defineEmits<{ (e: "next"): void; (e: "back"): void; (e: "reject"): void }>();
const props = withDefaults(
  defineProps<{ variant?: "onboarding" | "update"; loading?: boolean }>(),
  {
    variant: "onboarding",
    loading: false,
  },
);

const isUpdate = computed(() => props.variant === "update");
const titleKey = computed(() =>
  isUpdate.value ? "agreementUpdate.title" : "onboarding.agreement.title",
);
const subtitleKey = computed(() =>
  isUpdate.value ? "agreementUpdate.subtitle" : "onboarding.agreement.subtitle",
);
const acceptKey = computed(() => (isUpdate.value ? "agreementUpdate.accept" : "agreement.accept"));

/** 两份协议都读到结尾后才能勾选 */
const readAll = ref(false);
const agreed = ref(false);

const canContinue = computed(() => readAll.value && agreed.value);

const handleContinue = (): void => {
  if (!canContinue.value) return;
  emit("next");
};
</script>

<template>
  <div class="flex h-full w-full flex-col">
    <div class="mb-2 flex shrink-0 items-center gap-3">
      <IconFileText class="size-6 text-primary" />
      <h2 class="text-2xl font-bold">{{ t(titleKey) }}</h2>
    </div>
    <p class="mb-4 shrink-0 leading-relaxed text-on-surface-variant/70">
      {{ t(subtitleKey) }}
    </p>

    <AgreementDocument @read-all="readAll = true" />

    <div class="my-4 flex shrink-0 flex-col items-start gap-1.5">
      <SCheckbox v-model:checked="agreed" :disabled="!readAll" size="small">
        <span class="text-xs">{{ t("agreement.agree") }}</span>
      </SCheckbox>
      <span
        class="pl-6 text-xs text-on-surface-variant/40 transition-opacity"
        :class="readAll ? 'opacity-0' : 'opacity-100'"
      >
        {{ t("agreement.scrollHint") }}
      </span>
    </div>

    <div class="flex shrink-0 items-center gap-3">
      <SButton v-if="!isUpdate" variant="ghost" round :disabled="loading" @click="emit('back')">
        <template #icon><IconChevronLeft /></template>
        {{ t("onboarding.back") }}
      </SButton>
      <SButton v-else variant="secondary" round :disabled="loading" @click="emit('reject')">
        <template #icon><IconLogOut /></template>
        {{ t("agreementUpdate.reject") }}
      </SButton>
      <div class="flex-1" />
      <SButton
        type="primary"
        round
        :disabled="!canContinue"
        :loading="loading"
        @click="handleContinue"
      >
        {{ t(acceptKey) }}
        <template #icon><IconArrowRight /></template>
      </SButton>
    </div>
  </div>
</template>
