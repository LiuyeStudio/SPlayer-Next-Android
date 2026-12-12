import type { Ref } from "vue";

/** 歌曲列表对外暴露的批量模式句柄 */
export interface BatchListHandle {
  /** 进入批量管理模式 */
  enterBatch: () => void;
  /** 退出批量管理模式 */
  exitBatch: () => void;
  /** 当前是否处于批量管理模式 */
  batchActive: boolean;
}

/**
 * 顶栏「批量管理」按钮的进入/退出切换
 * 列表未挂载（空列表或未渲染）时保持未激活，点击不产生副作用
 * @param listRef - 歌曲列表组件引用
 * @returns batchActive 当前批量模式状态，toggleBatch 切换进入/退出
 */
export const useBatchToggle = (listRef: Ref<BatchListHandle | null | undefined>) => {
  const batchActive = computed(() => listRef.value?.batchActive ?? false);

  const toggleBatch = (): void => {
    if (batchActive.value) listRef.value?.exitBatch();
    else listRef.value?.enterBatch();
  };

  return { batchActive, toggleBatch };
};
