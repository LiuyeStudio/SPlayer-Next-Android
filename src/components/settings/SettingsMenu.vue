<script setup lang="ts">
import type { SettingCategory } from "@/types/settings-schema";
import type { SMenuItem } from "@/components/ui/SMenu.vue";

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
</script>

<template>
  <SMenu
    :items="menuItems"
    :model-value="activeId"
    active-variant="neutral"
    center-active-on-mount
    @select="emit('select', $event)"
  />
</template>
