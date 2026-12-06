<script setup lang="ts">
import PlayerLyric from "../../shared/PlayerLyric.vue";

defineProps<{
  /** 歌词页是否为当前页，非当前页时冻结歌词引擎 */
  active: boolean;
}>();

/** 顶栏占位高度，与 PlayerTopBar 的 min-h-14 加安全区保持一致 */
const TOP_INSET = "calc(var(--safe-top) + 3.5rem)";
</script>

<template>
  <div class="flex h-full flex-col text-cover">
    <div class="shrink-0" :style="{ height: TOP_INSET }" />
    <PlayerLyric :visible="active" />
  </div>
</template>
