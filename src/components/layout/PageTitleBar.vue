<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    title: string;
    /** 没有可回退的历史时的兜底动作，例如设置详情直接进站时回到分类列表 */
    backHandler?: () => void;
    /** 没有可回退的历史时落到的地址 */
    fallback?: string;
    /** 是否显示返回按钮 */
    showBack?: boolean;
    /** 是否优先回退浏览器历史，弹窗这类没有路由栈的场景需要关掉 */
    preferHistory?: boolean;
    /** 标题字号与字重，按页面层级覆盖 */
    titleClass?: string;
  }>(),
  {
    fallback: "/",
    showBack: true,
    preferHistory: true,
    titleClass: "text-lg font-semibold",
  },
);

const router = useRouter();
const { t } = useI18n();

/** 返回上一页，返回按钮固定在标题左侧 */
const onBack = (): void => {
  const canGoBack = Boolean(window.history.state?.back);
  if (props.preferHistory && canGoBack) {
    router.back();
    return;
  }
  if (props.backHandler) {
    props.backHandler();
    return;
  }
  if (canGoBack) router.back();
  else void router.push(props.fallback);
};
</script>

<template>
  <div class="flex min-w-0 items-center gap-1.5">
    <button
      v-if="showBack"
      type="button"
      class="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-on-surface-variant/70 transition-colors hover:bg-on-surface/8 hover:text-on-surface"
      :aria-label="t('common.back')"
      @click="onBack"
    >
      <IconLucideChevronLeft class="size-5" />
    </button>
    <h1 class="min-w-0 flex-1 truncate text-on-surface" :class="titleClass">{{ title }}</h1>
    <slot name="actions" />
  </div>
</template>
