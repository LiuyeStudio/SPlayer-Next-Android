<script setup lang="ts">
import LoginDialog from "@/components/modals/LoginDialog.vue";
import { useUserStore } from "@/stores/user";
import IconLucideUserRound from "~icons/lucide/user-round";
import IconLucideLogIn from "~icons/lucide/log-in";
import IconLucideChevronLeft from "~icons/lucide/chevron-left";
import IconLucideArrowRight from "~icons/lucide/arrow-right";

const { t } = useI18n();
const emit = defineEmits<{ (e: "next"): void; (e: "back"): void; (e: "skip"): void }>();
const user = useUserStore();

const loginOpen = ref(false);

onMounted(() => {
  // 只查询登录态，不加载歌单等账号内容
  if (!user.isLoggedIn) void user.fetchStatus(false);
});
</script>

<template>
  <div class="flex h-full w-full flex-col">
    <div class="mb-8 flex shrink-0 flex-col items-center text-center">
      <h2 class="mb-2 text-2xl font-bold">{{ t("onboarding.login.title") }}</h2>
      <p class="leading-relaxed text-on-surface-variant/70">
        {{ t("onboarding.login.subtitle") }}
      </p>
    </div>

    <div
      class="flex flex-col items-center justify-center gap-4 rounded-xl border border-solid border-primary/10 bg-on-surface/4 px-5 py-7"
    >
      <template v-if="user.isLoggedIn && user.profile">
        <img
          v-if="user.profile.avatarUrl"
          :src="user.profile.avatarUrl"
          alt=""
          decoding="async"
          class="size-16 rounded-full object-cover"
        />
        <div v-else class="flex size-16 items-center justify-center rounded-full bg-primary/12">
          <IconLucideUserRound class="size-7 text-primary" />
        </div>
        <div class="text-center">
          <p class="text-base font-medium">{{ user.profile.nickname }}</p>
          <p class="mt-1 text-xs text-on-surface-variant/60">
            {{ t("onboarding.login.loggedIn") }}
          </p>
        </div>
      </template>

      <template v-else>
        <div class="flex size-16 items-center justify-center rounded-full bg-primary/12">
          <IconLucideUserRound class="size-7 text-primary/60" />
        </div>
        <SButton type="primary" round @click="loginOpen = true">
          <template #icon><IconLucideLogIn /></template>
          {{ t("onboarding.login.login") }}
        </SButton>
        <p class="text-center text-xs leading-relaxed text-on-surface-variant/50">
          {{ t("onboarding.login.hint") }}
        </p>
      </template>
    </div>

    <div class="mt-auto flex shrink-0 items-center gap-3 pt-8">
      <SButton variant="ghost" round @click="emit('back')">
        <template #icon><IconLucideChevronLeft /></template>
        {{ t("onboarding.back") }}
      </SButton>
      <div class="flex-1" />
      <SButton v-if="!user.isLoggedIn" variant="tertiary" round @click="emit('skip')">
        {{ t("onboarding.login.skip") }}
      </SButton>
      <SButton type="primary" round @click="emit('next')">
        {{ t("onboarding.next") }}
        <template #icon><IconLucideArrowRight /></template>
      </SButton>
    </div>

    <LoginDialog v-model:open="loginOpen" />
  </div>
</template>
