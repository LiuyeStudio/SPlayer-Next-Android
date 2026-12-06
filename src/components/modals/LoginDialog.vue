<script setup lang="ts">
import { useResponsiveLayout } from "@/composables/useResponsiveLayout";
import { useUserStore } from "@/stores/user";
import { toast } from "@/composables/useToast";
import { dialog } from "@/composables/useDialog";
import { REPO_NAME } from "@/utils/config";
import { detectPlatform } from "@/platform/detect";
import { loginErrorKey } from "@/platform/android/online/login-errors";
import { neteaseQrLoginAdapter, syncNeteaseDeviceName } from "@/apis/login/netease";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ "update:open": [value: boolean] }>();
const { t } = useI18n();
const { isCompact } = useResponsiveLayout();
const user = useUserStore();
const adapter = neteaseQrLoginAdapter;
const panelRef = useTemplateRef("panelRef");
const loading = ref(false);
const cookieDialogOpen = ref(false);

/** Android 端没有扫码面板，改为打开官方网页登录后自动保存 cookie */
const androidMode = detectPlatform() === "android";

/**
 * 展示登录失败原因
 *
 * 原生侧返回错误码时翻译成当前语言，桌面端返回的就是说明文字，直接展示
 * @param error - 登录接口返回的 error
 * @param detail - 原始失败原因，附加在文案后面便于排查
 */
const showLoginError = (error: string, detail?: string): void => {
  const key = loginErrorKey(error);
  const reason = key ? t(key) : error;
  const base = t("login.failed");
  const text = reason ? `${base}：${reason}` : base;
  toast.error(detail ? `${text}（${detail}）` : text);
};

/**
 * 登录完成后的状态刷新
 * @param credentialSaved - 是否已经在本次操作中保存了登录凭证
 * @returns 是否已拿到账号信息
 */
const finishLogin = async (credentialSaved = false): Promise<boolean> => {
  const ok = await user.fetchStatus();
  if (ok) {
    toast.success(t("login.success"));
    emit("update:open", false);
    return true;
  }
  toast.error(credentialSaved ? t("login.credentialSavedNoProfile") : t("login.failed"));
  return false;
};

const handleQrSuccess = async (): Promise<void> => {
  loading.value = true;
  try {
    if (!(await finishLogin())) void panelRef.value?.refresh();
  } finally {
    loading.value = false;
  }
};

/**
 * 打开网易云网页登录
 *
 * 原生弹出官方登录页，登录成功后 cookie 自动写入持久罐，这里只做状态刷新
 * @returns 无返回值，成功后关闭弹窗
 */
const openWebLogin = async (): Promise<void> => {
  if (loading.value) return;
  loading.value = true;
  try {
    const result = await window.api.apis.openLoginWeb("netease");
    if (!result.ok) {
      /** 用户主动返回不算失败，其余原因按错误码区分提示 */
      if (result.error !== "canceled") showLoginError(result.error, result.detail);
      return;
    }
    if (await finishLogin(true)) void syncNeteaseDeviceName();
  } finally {
    loading.value = false;
  }
};

const startAutoFetch = async (): Promise<void> => {
  if (loading.value) return;
  const ok = await dialog.confirm({
    title: t("login.autoFetchTitle"),
    content: t("login.autoFetchTip"),
    confirmText: t("login.autoFetchConfirm"),
    type: "warning",
  });
  if (!ok) return;
  loading.value = true;
  panelRef.value?.pause();
  try {
    const result = await window.api.apis.openLoginWeb("netease");
    if (!result.ok) {
      if (result.error !== "canceled") showLoginError(result.error, result.detail);
      panelRef.value?.resume();
      return;
    }
    if (!(await finishLogin(true))) void panelRef.value?.refresh();
    else void syncNeteaseDeviceName();
  } finally {
    loading.value = false;
  }
};

const openManualCookie = (): void => {
  panelRef.value?.pause();
  cookieDialogOpen.value = true;
};

const onCookieDialogOpen = (open: boolean): void => {
  cookieDialogOpen.value = open;
  if (!open && props.open) panelRef.value?.resume();
};
</script>

<template>
  <SDialog
    :open="open"
    :fullscreen="isCompact"
    :closable="false"
    width="380px"
    @update:open="emit('update:open', $event)"
  >
    <div
      class="flex flex-col items-center gap-4 py-3 lt-compact:min-h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-7rem)] lt-compact:justify-center"
    >
      <div class="flex flex-col items-center gap-2">
        <SLogo :size="48" />
        <div class="text-xl font-semibold text-on-surface">{{ REPO_NAME }}</div>
      </div>
      <template v-if="androidMode">
        <div class="flex w-full flex-col gap-3 pt-2">
          <div class="text-xs leading-5 text-on-surface/45">{{ t("login.webLoginTip") }}</div>
          <SButton
            type="primary"
            block
            class="mt-1"
            :loading="loading"
            :disabled="loading"
            @click="openWebLogin"
          >
            {{ loading ? t("login.webLogining") : t("login.webLogin") }}
          </SButton>
          <SButton variant="ghost" size="small" :disabled="loading" @click="openManualCookie">
            <template #icon><IconLucideKeyRound /></template>
            {{ t("login.manualCookie") }}
          </SButton>
        </div>
      </template>
      <template v-else>
        <QrLoginPanel
          ref="panelRef"
          class="mt-4"
          :active="open"
          :adapter="adapter"
          @success="handleQrSuccess"
        />
        <div class="flex items-center gap-2 pt-1">
          <SButton variant="ghost" size="small" :disabled="loading" @click="startAutoFetch">
            <template #icon><IconLucideScanLine /></template>
            {{ t("login.autoFetch") }}
          </SButton>
          <div class="h-3 w-px bg-outline-variant/40" />
          <SButton variant="ghost" size="small" :disabled="loading" @click="openManualCookie">
            <template #icon><IconLucideKeyRound /></template>
            {{ t("login.manualCookie") }}
          </SButton>
        </div>
      </template>
    </div>
    <template #footer="{ close }">
      <SButton variant="tertiary" class="mx-auto" :disabled="loading" @click="close">
        <template #icon><IconLucideX /></template>
        {{ t("common.cancel") }}
      </SButton>
    </template>
  </SDialog>
  <LoginCookieDialog
    :open="cookieDialogOpen"
    @update:open="onCookieDialogOpen"
    @success="emit('update:open', false)"
  />
</template>
