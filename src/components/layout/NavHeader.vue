<script setup lang="ts">
import { useSettingsDialog } from "@/settings/useSettingsDialog";
import { useWindowControls } from "@/composables/useWindowControls";
import { useResponsiveLayout } from "@/composables/useResponsiveLayout";
import { can, platform } from "@/platform/capabilities";
import { useThemeStore } from "@/stores/theme";
import { useUpdateStore } from "@/stores/update";
import type { DropdownMenuItem } from "@/components/ui/SDropdownMenu.vue";
import IconSun from "~icons/lucide/sun";
import IconMoon from "~icons/lucide/moon";
import IconMonitor from "~icons/lucide/monitor";
import IconRefreshCw from "~icons/lucide/refresh-cw";
import IconTerminal from "~icons/lucide/terminal";
import IconSettings from "~icons/lucide/settings";
import IconScaling from "~icons/lucide/scaling";
import IconPuzzle from "~icons/lucide/puzzle";
import IconMenu from "~icons/lucide/menu";

/** 请求外壳打开窄屏侧栏抽屉 */
const emit = defineEmits<(e: "open-sidebar") => void>();

const router = useRouter();
const { t } = useI18n();
const { show: showSettings } = useSettingsDialog();
const theme = useThemeStore();
const update = useUpdateStore();
const { isBorderless } = useWindowControls();
const { isCompact } = useResponsiveLayout();

/** 桌面窗口控制区是否可见 */
const showWindowControls = computed(() => isBorderless.value && can("windowControls"));

/** 返回上一页，没有可回退的历史时回到首页 */
const goBack = (): void => {
  if (window.history.state?.back) router.back();
  else void router.push("/");
};

/** 界面缩放弹窗开关 */
const uiZoomOpen = ref(false);

const themeIcon = computed(() => {
  if (theme.mode === "light") return IconMoon;
  if (theme.mode === "dark") return IconMonitor;
  return IconSun;
});

const themeLabel = computed(() => {
  if (theme.mode === "light") return t("settings.themeMode.dark");
  if (theme.mode === "dark") return t("settings.themeMode.system");
  return t("settings.themeMode.light");
});

const menuItems = computed<DropdownMenuItem[]>(() => [
  {
    key: "theme",
    label: themeLabel.value,
    icon: themeIcon.value,
    disabled: theme.appearanceStyle === "image",
  },
  // 移动端没有窗口缩放手感，改为插件快速入口
  ...(platform === "android"
    ? [{ key: "plugins", label: t("settings.group.plugins"), icon: IconPuzzle }]
    : [{ key: "uiZoom", label: t("uiZoom.title"), icon: IconScaling }]),
  { key: "reload", label: t("nav.reload"), icon: IconRefreshCw, separator: true },
  // WebView 内没有可用的开发者工具
  ...(platform === "android"
    ? []
    : [{ key: "devtools", label: t("nav.devtools"), icon: IconTerminal }]),
  { key: "settings", label: t("nav.globalSettings"), icon: IconSettings },
]);

const onMenuSelect = (key: string): void => {
  if (key === "theme") theme.cycleMode();
  else if (key === "reload") location.reload();
  else if (key === "devtools") window.api.system.toggleDevTools();
  else if (key === "uiZoom") uiZoomOpen.value = true;
  else if (key === "plugins") showSettings("plugins");
  else if (key === "settings") showSettings();
};
</script>

<template>
  <div class="flex items-center justify-between flex-1 h-full min-w-0 app-drag-region">
    <!-- 左侧 -->
    <div class="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
      <!-- 窄屏由抽屉承载侧栏，用汉堡按钮唤起 -->
      <SButton
        v-if="isCompact"
        class="app-no-drag shrink-0"
        variant="tertiary"
        circle
        :size="44"
        :icon-size="22"
        :title="t('nav.openSidebar')"
        @click="emit('open-sidebar')"
      >
        <template #icon><IconMenu /></template>
      </SButton>
      <SButton
        v-if="!isCompact"
        class="app-no-drag shrink-0"
        variant="tertiary"
        circle
        :size="40"
        :icon-size="20"
        @click="goBack"
      >
        <template #icon><IconLucideChevronLeft /></template>
      </SButton>
      <SButton
        v-if="!isCompact"
        class="app-no-drag shrink-0"
        variant="tertiary"
        circle
        :size="40"
        :icon-size="20"
        @click="router.forward()"
      >
        <template #icon><IconLucideChevronRight /></template>
      </SButton>
      <NavSearch />
      <SButton
        v-if="update.hasUpdate"
        class="app-no-drag shrink-0 lt-md:hidden"
        variant="tertiary"
        circle
        :size="40"
        :icon-size="20"
        :title="t('update.dialogTitle')"
        @click="update.openDialog()"
      >
        <template #icon><IconLucideCircleArrowUp /></template>
      </SButton>
    </div>
    <!-- 中间 -->
    <div class="flex-1 h-full min-w-4" />
    <!-- 右侧 -->
    <div class="flex items-center gap-2 sm:gap-3 shrink-0">
      <NavUser />
      <SDropdownMenu :items="menuItems" @select="onMenuSelect">
        <template #trigger>
          <SButton class="app-no-drag shrink-0" variant="tertiary" circle :size="40">
            <template #icon><IconLucideSettings /></template>
          </SButton>
        </template>
      </SDropdownMenu>
      <SDivider v-if="showWindowControls" vertical />
      <WindowControls />
    </div>
    <UiZoomDialog v-model:open="uiZoomOpen" />
  </div>
</template>
