import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { CURRENT_AGREEMENT_VERSION } from "@shared/constants/agreement";
import { installOnboardingGate } from "./onboardingGate";

/** 门禁依赖的系统配置状态，测试里逐条改写 */
const settingsState = vi.hoisted(() => ({
  systemLoaded: true,
  onboardingCompleted: true,
  agreedAgreementVersion: Number.MAX_SAFE_INTEGER,
  configLoadFails: false,
}));

vi.mock("@/stores/settings", () => ({
  useSettingsStore: () => ({
    get systemLoaded() {
      return settingsState.systemLoaded;
    },
    get system() {
      return {
        system: {
          onboardingCompleted: settingsState.onboardingCompleted,
          agreedAgreementVersion: settingsState.agreedAgreementVersion,
        },
      };
    },
    ensureSystemLoaded: async (): Promise<void> => {
      // 模拟拉取配置失败：systemLoaded 保持 false
      if (settingsState.configLoadFails) return;
      settingsState.systemLoaded = true;
    },
  }),
}));

const StubPage = defineComponent({ render: () => h("div") });

/**
 * 构造只含门禁相关页面的测试路由
 * @returns 内存历史路由实例
 */
const createTestRouter = () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/onboarding", name: "onboarding", component: StubPage },
      { path: "/agreement-update", name: "agreement-update", component: StubPage },
      { path: "/", name: "home", component: StubPage },
    ],
  });
  installOnboardingGate(router);
  return router;
};

describe("首启引导与协议门禁", () => {
  beforeEach(() => {
    settingsState.systemLoaded = true;
    settingsState.onboardingCompleted = true;
    settingsState.agreedAgreementVersion = CURRENT_AGREEMENT_VERSION;
    settingsState.configLoadFails = false;
  });

  it("未完成引导时任何页面都跳转到 onboarding", async () => {
    settingsState.onboardingCompleted = false;
    const router = createTestRouter();
    await router.push("/");
    expect(router.currentRoute.value.name).toBe("onboarding");
  });

  it("已完成引导且协议版本有效时放行", async () => {
    const router = createTestRouter();
    await router.push("/");
    expect(router.currentRoute.value.name).toBe("home");
  });

  it("协议版本过期时跳转到 agreement-update", async () => {
    settingsState.agreedAgreementVersion = CURRENT_AGREEMENT_VERSION - 1;
    const router = createTestRouter();
    await router.push("/");
    expect(router.currentRoute.value.name).toBe("agreement-update");
  });

  it("onboarding 页面自身不会被重定向", async () => {
    settingsState.onboardingCompleted = false;
    const router = createTestRouter();
    await router.push("/onboarding");
    expect(router.currentRoute.value.name).toBe("onboarding");
  });

  it("协议版本过期时 onboarding 页面不会来回跳转", async () => {
    settingsState.onboardingCompleted = false;
    settingsState.agreedAgreementVersion = CURRENT_AGREEMENT_VERSION - 1;
    const router = createTestRouter();
    await router.push("/onboarding");
    expect(router.currentRoute.value.name).toBe("onboarding");
  });

  it("配置未加载完成时不把默认值当成真实状态", async () => {
    settingsState.systemLoaded = false;
    settingsState.configLoadFails = true;
    settingsState.onboardingCompleted = false;
    const router = createTestRouter();
    await router.push("/");
    expect(router.currentRoute.value.name).toBe("home");
  });

  it("配置加载完成后按真实状态判断", async () => {
    settingsState.systemLoaded = false;
    settingsState.onboardingCompleted = false;
    const router = createTestRouter();
    await router.push("/");
    expect(router.currentRoute.value.name).toBe("onboarding");
  });
});
