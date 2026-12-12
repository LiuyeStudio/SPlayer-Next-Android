<script setup lang="ts">
import type { SettingCategory } from "@/types/settings-schema";
import type { SMenuItem } from "@/components/ui/SMenu.vue";
import { useResponsiveLayout } from "@/composables/useResponsiveLayout";

const props = defineProps<{
  categories: SettingCategory[];
  activeId: string;
  /** 分类链接前缀，设置后每项按 <a> 渲染（独立设置页使用） */
  linkBase?: string;
}>();

const emit = defineEmits<{
  select: [id: string];
}>();

const { t } = useI18n();

const menuItems = computed<SMenuItem[]>(() =>
  props.categories.map((cat) => ({
    key: cat.id,
    label: t(`settings.group.${cat.id}`),
    icon: cat.icon,
    to: props.linkBase ? `${props.linkBase}${cat.id}` : undefined,
  })),
);

/** 竖屏手机上去掉当前分类的高亮，宽屏保留底色与文字强调作为定位指示 */
const { isCompact } = useResponsiveLayout();
const activeVariant = computed(() => (isCompact.value ? "none" : "neutral"));
</script>

<template>
  <SMenu
    :items="menuItems"
    :model-value="activeId"
    :active-variant="activeVariant"
    center-active-on-mount
    @select="emit('select', $event)"
  />
</template>
