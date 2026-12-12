import type { SettingSection } from "@/types/settings-schema";
import router from "@/router";

/** 服务协议与隐私政策入口，挂到「关于」页底部 */
export const legalSection: SettingSection = {
  id: "legal",
  items: [
    {
      key: "agreementEntry",
      type: "button",
      action: () => {
        void router.push({ name: "agreement" });
      },
    },
  ],
};
