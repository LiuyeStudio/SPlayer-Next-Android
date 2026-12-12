<script setup lang="ts">
import IconLucideScrollText from "~icons/lucide/scroll-text";
import IconLucideCheck from "~icons/lucide/check";

interface AgreementBlock {
  heading: string;
  body: string[];
}

/**
 * 与容器底部相距多少像素内算读完
 * Android WebView 的 scrollTop 带小数，UI Zoom 与亚像素排版还会放大残差，
 * 之前按 8px 判定在真机上经常永远差十几像素，导致勾选框始终不可用
 */
const READ_END_SLACK = 28;

/** scrollend 不可用时的兜底防抖，等惯性滚动与布局收敛后再量一次 */
const SCROLL_SETTLE_DELAY = 120;

/** 服务协议读到底后停留片刻再跳到隐私政策，让用户看清已经到末尾 */
const TAB_SWITCH_DELAY = 250;

const emit = defineEmits<{ (e: "read-all"): void }>();

const { t, tm, locale } = useI18n();

const TABS = ["tos", "privacy"] as const;
type TabKey = (typeof TABS)[number];

const activeTab = ref<TabKey>("tos");
const readTabs = reactive<Record<TabKey, boolean>>({ tos: false, privacy: false });
const scrollRef = ref<HTMLElement | null>(null);
const contentRef = ref<HTMLElement | null>(null);

/** Chromium 114+ 才有 scrollend，没有时靠滚动防抖兜底 */
const supportsScrollEnd = "onscrollend" in window;

/** 当前标签页的协议正文，随语言与标签页变化重新取文案 */
const blocks = ref<AgreementBlock[]>([]);

const refreshBlocks = (): void => {
  blocks.value = (tm(`agreement.${activeTab.value}.blocks`) as unknown as AgreementBlock[]) ?? [];
};

watch([activeTab, locale], refreshBlocks, { immediate: true });

/** 判断滚动容器是否已到底 */
const isAtEnd = (el: HTMLElement): boolean =>
  el.scrollHeight - el.scrollTop - el.clientHeight <= READ_END_SLACK;

/** 标记指定标签页已读完，两页都读完后通知父组件解锁勾选 */
const markRead = (tab: TabKey): void => {
  if (readTabs[tab]) return;
  readTabs[tab] = true;
  if (readTabs.tos && readTabs.privacy) emit("read-all");
};

/** 自动切页定时器，只保留首次到达末尾的那一次 */
let privacyTimer: number | null = null;

/** 服务协议首次读到底后自动接到隐私政策，用户不必再点一次 tab */
const schedulePrivacyTab = (): void => {
  if (privacyTimer !== null) return;
  privacyTimer = window.setTimeout(() => {
    privacyTimer = null;
    // 隐私页已经读过说明同意已解锁，此时再跳页只会打断用户
    if (readTabs.privacy) return;
    void switchTab("privacy");
  }, TAB_SWITCH_DELAY);
};

/** 读到末尾后的统一出口，重复触发不会有副作用 */
const confirmRead = (tab: TabKey): void => {
  if (readTabs[tab]) return;
  markRead(tab);
  if (tab === "tos") schedulePrivacyTab();
};

/** 量一次当前标签页是否已到末尾，挂载、切页与布局变化后都要调用 */
const measureEnd = (): void => {
  const el = scrollRef.value;
  if (el && isAtEnd(el)) confirmRead(activeTab.value);
};

/** 兜底复测的定时器 */
let settleTimer: number | null = null;

/** 没有 scrollend 时延迟复测，惯性滚动和重排后的位置才算数 */
const scheduleSettleMeasure = (): void => {
  if (settleTimer !== null) window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => {
    settleTimer = null;
    measureEnd();
  }, SCROLL_SETTLE_DELAY);
};

const onScroll = (): void => {
  measureEnd();
  if (!supportsScrollEnd) scheduleSettleMeasure();
};

/**
 * 切换协议标签页
 * @param tab - 目标标签页
 */
const switchTab = async (tab: TabKey): Promise<void> => {
  if (activeTab.value === tab) return;
  activeTab.value = tab;
  await nextTick();
  if (!scrollRef.value) return;
  scrollRef.value.scrollTop = 0;
  measureEnd();
};

/** 字号、UI Zoom、横竖屏都会改变容器与正文尺寸，变化后重新量一次 */
let resizeObserver: ResizeObserver | null = null;

onMounted(() => {
  measureEnd();
  resizeObserver = new ResizeObserver(measureEnd);
  if (scrollRef.value) resizeObserver.observe(scrollRef.value);
  if (contentRef.value) resizeObserver.observe(contentRef.value);
});

onBeforeUnmount(() => {
  if (privacyTimer !== null) window.clearTimeout(privacyTimer);
  if (settleTimer !== null) window.clearTimeout(settleTimer);
  resizeObserver?.disconnect();
  resizeObserver = null;
});
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="mb-3 flex shrink-0 items-center gap-1.5">
      <SButton
        v-for="tab in TABS"
        :key="tab"
        :type="activeTab === tab ? 'primary' : 'default'"
        :variant="activeTab === tab ? 'secondary' : 'tertiary'"
        size="small"
        round
        :icon-size="13"
        @click="switchTab(tab)"
      >
        <template #icon><IconLucideScrollText /></template>
        {{ t(`agreement.tabs.${tab}`) }}
        <IconLucideCheck v-if="readTabs[tab]" class="ml-0.5 size-3 text-primary" />
      </SButton>
      <span class="ml-auto truncate text-xs text-on-surface-variant/50">
        {{ t("agreement.meta") }}
      </span>
    </div>

    <div
      ref="scrollRef"
      class="min-h-0 flex-1 overflow-y-auto rounded-xl bg-on-surface/4 px-5 py-4 border border-solid border-primary/10"
      @scroll.passive="onScroll"
      @scrollend.passive="measureEnd"
    >
      <div ref="contentRef">
        <h3 class="mb-3 text-base font-semibold">{{ t(`agreement.${activeTab}.title`) }}</h3>
        <section v-for="(block, index) in blocks" :key="index" class="mb-4 last:mb-0">
          <h4 class="mb-1.5 text-sm font-semibold">{{ block.heading }}</h4>
          <p
            v-for="(paragraph, pIndex) in block.body"
            :key="pIndex"
            class="mb-2 text-sm leading-relaxed text-on-surface-variant/80 last:mb-0"
          >
            {{ paragraph }}
          </p>
        </section>
      </div>
    </div>
  </div>
</template>
