import router from "@/router";
import { detectPlatform } from "@/platform/detect";
import { setPlayerExpanded } from "@/services/playerTransition";
import { useStatusStore } from "@/stores/status";

const open = ref(false);
const initialCategory = ref("general");
const initialHighlight = ref<string>();
const initialParentKeys = ref<string[]>([]);

/** 从全屏播放器进入设置时是否需要收起播放器并在离开设置后恢复 */
let resumePlayerAfterSettings = false;

/** 设置族路由：在这些页面之间跳转不算离开设置，不该弹回全屏播放器 */
const SETTINGS_ROUTES = new Set(["settings", "plugin-market"]);

router.afterEach((to) => {
  if (!resumePlayerAfterSettings) return;
  if (typeof to.name === "string" && SETTINGS_ROUTES.has(to.name)) return;
  resumePlayerAfterSettings = false;
  setPlayerExpanded(true);
});

/**
 * 设置弹窗控制
 * 全局单例，任何组件都可调用 show() 打开设置；Android 以独立页面承载
 */
export const useSettingsDialog = () => ({
  open,
  initialCategory,
  initialHighlight,
  initialParentKeys,

  /**
   * 打开设置
   * @param category - 本次定向到的分类
   * @param highlight - 需高亮定位的设置项 key
   * @param parentKeys - 高亮项从外到内的父项键名，子项收起时回退定位父项
   */
  show: (category?: string, highlight?: string, parentKeys: string[] = []) => {
    const android = detectPlatform() === "android";
    /** 未指定分类时不沿用记忆值，进入设置主界面由用户自己选 */
    const nextCategory =
      category ?? (android ? "general" : useStatusStore().settingsCategory || "general");
    initialCategory.value = nextCategory;
    initialHighlight.value = highlight;
    initialParentKeys.value = parentKeys;
    if (android) {
      // 设置是独立路由，全屏播放器盖在路由之上会挡住设置页，先收起播放器
      const status = useStatusStore();
      if (status.isPlayerExpanded) {
        resumePlayerAfterSettings = true;
        setPlayerExpanded(false);
      }
      void router.push({
        name: "settings",
        query: {
          ...(category ? { category: nextCategory } : {}),
          ...(highlight ? { highlight } : {}),
        },
      });
      return;
    }
    open.value = true;
  },

  /** 关闭设置弹窗 */
  hide: () => {
    open.value = false;
  },

  /** 记忆用户手动选择的大分类 */
  rememberCategory: (category: string) => {
    useStatusStore().settingsCategory = category;
  },
});
