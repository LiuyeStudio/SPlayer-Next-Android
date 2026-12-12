<script setup lang="ts">
import type { Component, VNode, ComponentPublicInstance } from "vue";

export interface SMenuItem {
  /** 菜单项类型 */
  type?: "item" | "divider" | "group";
  key: string;
  label?: string;
  icon?: Component;
  /** 目标地址，设置后按链接渲染，便于拖拽与系统手势识别 */
  to?: string;
  /** 封面 URL */
  cover?: string;
  /** 是否以封面形式展示 */
  showCover?: boolean;
  disabled?: boolean;
  /** group 类型的自定义渲染内容 */
  render?: () => VNode;
  /** item 类型的行尾自定义内容 */
  trailing?: () => VNode;
}

const props = withDefaults(
  defineProps<{
    items: SMenuItem[];
    modelValue?: string;
    /** 尺寸：small（紧凑）| medium（默认）| large（宽松） */
    size?: "small" | "medium" | "large";
    /** 折叠模式 */
    collapsed?: boolean;
    /** 挂载时把选中项滚动到可视区中间 */
    centerActiveOnMount?: boolean;
    /** 选中态配色，neutral 用于不希望用主色强调的列表（如设置分类），none 表示选中项与普通项完全一致 */
    activeVariant?: "primary" | "neutral" | "none";
  }>(),
  {
    size: "medium",
    collapsed: false,
    centerActiveOnMount: false,
    activeVariant: "primary",
  },
);

const emit = defineEmits<{
  "update:modelValue": [key: string];
  select: [key: string];
}>();

/** 各菜单项行元素，按 key 收集，用于定位选中项 */
const itemEls = new Map<string, HTMLElement>();
const setItemEl = (key: string, el: Element | ComponentPublicInstance | null): void => {
  if (el instanceof HTMLElement) itemEls.set(key, el);
  else itemEls.delete(key);
};

/** 菜单容器，选中底色按它的坐标系定位 */
const navRef = ref<HTMLElement>();
/** 选中底色的位置与尺寸，随选中项滑动 */
const pillStyle = ref<Record<string, string>>({});
/** 首次定位完成前不加过渡，避免从左上角飞入 */
const pillReady = ref(false);

/**
 * 把选中底色对齐到当前选中项
 * @returns 无返回值
 */
const updatePill = (): void => {
  const nav = navRef.value;
  const el = props.modelValue ? itemEls.get(props.modelValue) : undefined;
  if (!nav || !el) {
    pillStyle.value = {};
    return;
  }
  pillStyle.value = {
    top: `${el.offsetTop}px`,
    left: `${el.offsetLeft}px`,
    width: `${el.offsetWidth}px`,
    height: `${el.offsetHeight}px`,
  };
  if (!pillReady.value) requestAnimationFrame(() => (pillReady.value = true));
};

onMounted(() => {
  nextTick(updatePill);
  if (!props.centerActiveOnMount) return;
  const key = props.modelValue;
  if (!key) return;
  nextTick(() => itemEls.get(key)?.scrollIntoView({ block: "center" }));
});

useResizeObserver(navRef, () => nextTick(updatePill));
watch(
  () => [props.modelValue, props.items, props.collapsed, props.activeVariant],
  () => nextTick(updatePill),
  { deep: true },
);

const sizeClass = computed(() => {
  const collapsed = props.collapsed;
  switch (props.size) {
    case "small":
      return {
        item: "h-9 px-2.5 text-sm gap-2.5",
        coverItem: "h-11 px-2.5 text-sm gap-2.5",
        icon: collapsed ? "size-5" : "size-4.5",
        cover: collapsed ? "size-6" : "size-8",
      };
    case "large":
      return {
        item: "h-11 px-3.5 text-[15px] gap-3.5",
        coverItem: collapsed
          ? "h-14 px-2.5 text-[15px] gap-3.5"
          : "h-14 px-3.5 text-[15px] gap-3.5",
        icon: collapsed ? "size-6" : "size-5.5",
        cover: collapsed ? "size-7" : "size-10",
      };
    default:
      return {
        item: "h-10.5 px-3 text-sm gap-3",
        coverItem: collapsed ? "h-13 px-2.5 text-sm gap-3" : "h-13 px-3 text-sm gap-3",
        icon: collapsed ? "size-5.5" : "size-5",
        cover: collapsed ? "size-7" : "size-9",
      };
  }
});

const handleSelect = (item: SMenuItem) => {
  if (item.disabled) return;
  emit("update:modelValue", item.key);
  emit("select", item.key);
};

/** 选中态配色：neutral 用中性底色避免主色强调，none 不留底色也不改变文字颜色（设置分类列表用） */
const activeClass = computed(() => {
  if (props.activeVariant === "none") return "";
  return props.activeVariant === "neutral" ? "text-on-surface" : "text-primary";
});

/** 选中底色的配色，none 不渲染底色 */
const pillClass = computed(() => {
  if (props.activeVariant === "neutral") return "bg-on-surface/10";
  if (props.activeVariant === "primary") return "bg-primary/10";
  return "";
});
</script>

<template>
  <nav ref="navRef" class="relative flex flex-col gap-1">
    <!-- 选中底色：单独一层随选中项滑动，避免逐项底色生硬切换 -->
    <div
      v-if="pillClass && pillStyle.height"
      class="pointer-events-none absolute rounded-lg"
      :class="[
        pillReady
          ? 'transition-[top,left,width,height] duration-300 ease-[cubic-bezier(0.4,0,0.2,1)]'
          : '',
        pillClass,
      ]"
      :style="pillStyle"
    >
      <span
        v-if="activeVariant === 'primary'"
        class="absolute left-0 top-2 bottom-2 w-0.75 rounded-full bg-primary"
      />
    </div>
    <template v-for="item in items" :key="item.key">
      <!-- 分隔线 -->
      <SDivider v-if="item.type === 'divider'" class="mx-1" />
      <!-- 分类标题 -->
      <div
        v-else-if="item.type === 'group' && item.render"
        class="overflow-hidden transition-[max-height,opacity] duration-300"
        :class="collapsed ? 'max-h-0 opacity-0' : 'max-h-11 opacity-100'"
      >
        <component :is="item.render" />
      </div>
      <!-- 菜单项 -->
      <STooltip
        v-else-if="!item.type || item.type === 'item'"
        :content="item.label ?? ''"
        :disabled="!collapsed"
        :side-offset="12"
        side="right"
      >
        <component
          :is="item.to ? 'a' : 'div'"
          :ref="(el) => setItemEl(item.key, el)"
          :href="item.to"
          :data-menu-key="item.key"
          class="relative flex items-center rounded-lg cursor-pointer select-none overflow-hidden whitespace-nowrap no-underline transition-[background-color,color,height,padding] duration-250 lt-md:min-h-11"
          :class="[
            item.showCover ? sizeClass.coverItem : sizeClass.item,
            modelValue === item.key && activeVariant !== 'none'
              ? activeClass
              : 'text-on-surface/80 menu-row-idle',
            item.disabled ? 'opacity-40 pointer-events-none' : '',
          ]"
          @click="handleSelect(item)"
        >
          <SImg
            v-if="item.showCover"
            :src="item.cover"
            :class="[
              sizeClass.cover,
              'shrink-0 rounded-md object-cover transition-[width,height] duration-300',
            ]"
          />
          <component
            :is="item.icon"
            v-else-if="item.icon"
            :class="[sizeClass.icon, 'shrink-0 transition-[width,height] duration-300']"
          />
          <span
            class="flex-1 min-w-0 truncate transition-opacity duration-300"
            :class="collapsed ? 'opacity-0' : 'opacity-100'"
          >
            {{ item.label }}
          </span>
          <!-- 行尾自定义 -->
          <div
            v-if="!collapsed && item.trailing"
            class="shrink-0 transition-opacity duration-300"
            @click.stop
          >
            <component :is="item.trailing" />
          </div>
        </component>
      </STooltip>
    </template>
  </nav>
</template>

<style scoped>
/* 悬停底色只在支持悬停的设备生效，触摸端点击后不会残留 */
@media (hover: hover) {
  .menu-row-idle:hover {
    background-color: color-mix(in srgb, rgb(var(--s-on-surface)) 5%, transparent);
  }
}
</style>
