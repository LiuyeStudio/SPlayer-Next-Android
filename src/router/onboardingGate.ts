import type { Router } from "vue-router";
import { useSettingsStore } from "@/stores/settings";
import { CURRENT_AGREEMENT_VERSION } from "@shared/constants/agreement";

const ONBOARDING_ROUTE = "onboarding";
const AGREEMENT_UPDATE_ROUTE = "agreement-update";

/**
 * 安装首次引导与协议版本门禁
 *
 * 先判断是否走完引导，再判断已同意的协议版本是否过期；
 * 冷启动时配置可能还没读完，门禁先等系统配置真正加载完，避免把默认值当成用户状态
 * @param router - 目标路由实例
 */
export const installOnboardingGate = (router: Router): void => {
  router.beforeEach(async (to) => {
    const settings = useSettingsStore();
    await settings.ensureSystemLoaded();
    // 配置读取失败时默认值不代表用户状态，放行避免把老用户反复弹回引导
    if (!settings.systemLoaded) return true;

    const { onboardingCompleted, agreedAgreementVersion } = settings.system.system;

    if (onboardingCompleted !== true) {
      return to.name === ONBOARDING_ROUTE ? true : { name: ONBOARDING_ROUTE, replace: true };
    }

    if (agreedAgreementVersion < CURRENT_AGREEMENT_VERSION) {
      return to.name === AGREEMENT_UPDATE_ROUTE
        ? true
        : { name: AGREEMENT_UPDATE_ROUTE, replace: true };
    }

    return true;
  });
};
