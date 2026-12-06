import type { SettingCategory } from "@/types/settings-schema";
import HotkeyConfig from "@/components/settings/custom/HotkeyConfig.vue";
import { can } from "@/platform/capabilities";
import IconLucideKeyboard from "~icons/lucide/keyboard";

const hotkeysCategory: SettingCategory = {
  id: "hotkeys",
  icon: IconLucideKeyboard,
  // 移动端无全局快捷键
  visible: () => can("hotkey"),
  sections: [
    {
      id: "hotkeys",
      items: [
        {
          key: "hotkeys",
          type: "custom",
          component: HotkeyConfig,
          fullWidth: true,
        },
      ],
    },
  ],
};

export default hotkeysCategory;
