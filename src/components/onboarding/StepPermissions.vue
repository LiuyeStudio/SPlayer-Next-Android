<script setup lang="ts">
import IconLucideBellRing from "~icons/lucide/bell-ring";
import IconLucideBatteryCharging from "~icons/lucide/battery-charging";
import IconLucideExternalLink from "~icons/lucide/external-link";
import IconLucideChevronLeft from "~icons/lucide/chevron-left";
import IconLucideArrowRight from "~icons/lucide/arrow-right";

const { t } = useI18n();
const emit = defineEmits<{ (e: "next"): void; (e: "back"): void; (e: "skip"): void }>();

/** 通知权限状态，null 表示首次查询尚未返回 */
const notificationGranted = ref<boolean | null>(null);
/** 是否已申请过且被拒绝，用于提示只能去系统设置手动开启 */
const notificationDenied = ref(false);
/** 申请中，避免弹框期间重复点击 */
const requesting = ref(false);

/** 跳转到系统应用设置页自行开启权限 */
const openSystemSettings = (): void => {
  void window.api.system.openSettings();
};

/** 重新查询通知权限并同步卡片状态 */
const refreshNotificationPermission = async (): Promise<void> => {
  const granted = await window.api.system.checkNotificationPermission();
  notificationGranted.value = granted;
  if (granted) notificationDenied.value = false;
};

/**
 * 申请通知权限
 *
 * 系统弹框关闭后才 resolve；用户拒绝后系统不再弹框，此处不做重试
 */
const requestNotification = async (): Promise<void> => {
  if (requesting.value) return;
  requesting.value = true;
  try {
    const granted = await window.api.system.requestNotificationPermission();
    notificationGranted.value = granted;
    notificationDenied.value = !granted;
  } finally {
    requesting.value = false;
  }
};

/** 回到前台时复查权限，用户可能刚在系统设置里改过 */
const handleVisibilityChange = (): void => {
  if (document.visibilityState === "visible") void refreshNotificationPermission();
};

onMounted(() => {
  void refreshNotificationPermission();
  document.addEventListener("visibilitychange", handleVisibilityChange);
});

// 引导步骤可能被 KeepAlive 缓存，重新激活时再复查一次
onActivated(() => {
  void refreshNotificationPermission();
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", handleVisibilityChange);
});
</script>

<template>
  <div class="flex h-full w-full flex-col">
    <div class="mb-8 flex shrink-0 flex-col items-center text-center">
      <h2 class="mb-2 text-2xl font-bold">{{ t("onboarding.permissions.title") }}</h2>
      <p class="leading-relaxed text-on-surface-variant/70">
        {{ t("onboarding.permissions.subtitle") }}
      </p>
    </div>

    <div class="flex flex-col gap-3">
      <section class="rounded-xl border border-solid border-primary/10 bg-on-surface/4 px-5 py-4">
        <div class="mb-1.5 flex items-center gap-2">
          <IconLucideBellRing class="size-4 text-primary" />
          <h3 class="text-sm font-semibold">
            {{ t("onboarding.permissions.notification.title") }}
          </h3>
          <span
            v-if="notificationGranted !== null"
            class="rounded-full px-2 py-0.5 text-[11px] font-medium"
            :class="
              notificationGranted
                ? 'bg-primary/12 text-primary'
                : 'bg-on-surface/10 text-on-surface-variant/70'
            "
          >
            {{
              notificationGranted
                ? t("onboarding.permissions.notification.enabled")
                : t("onboarding.permissions.notification.disabled")
            }}
          </span>
        </div>
        <p class="text-sm leading-relaxed text-on-surface-variant/70">
          {{ t("onboarding.permissions.notification.desc") }}
        </p>

        <div v-if="notificationGranted === false" class="mt-3 flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <SButton
              type="primary"
              variant="secondary"
              round
              size="small"
              :loading="requesting"
              @click="requestNotification"
            >
              <template #icon><IconLucideBellRing /></template>
              {{ t("onboarding.permissions.notification.enable") }}
            </SButton>
            <SButton variant="tertiary" round size="small" @click="openSystemSettings">
              <template #icon><IconLucideExternalLink /></template>
              {{ t("onboarding.permissions.openSettings") }}
            </SButton>
          </div>
          <p v-if="notificationDenied" class="text-xs leading-relaxed text-on-surface-variant/60">
            {{ t("onboarding.permissions.notification.denied") }}
          </p>
        </div>
      </section>

      <section class="rounded-xl border border-solid border-primary/10 bg-on-surface/4 px-5 py-4">
        <div class="mb-1.5 flex items-center gap-2">
          <IconLucideBatteryCharging class="size-4 text-primary" />
          <h3 class="text-sm font-semibold">{{ t("onboarding.permissions.background.title") }}</h3>
        </div>
        <p class="text-sm leading-relaxed text-on-surface-variant/70">
          {{ t("onboarding.permissions.background.desc") }}
        </p>
        <div class="mt-3">
          <SButton variant="secondary" round size="small" @click="openSystemSettings">
            <template #icon><IconLucideExternalLink /></template>
            {{ t("onboarding.permissions.openSettings") }}
          </SButton>
        </div>
      </section>
    </div>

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
