import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { isLoginGatedPath } from "./loginGate";

const StubPage = defineComponent({ render: () => h("div") });

/**
 * 构造与主路由同构的测试路由表：登录门禁页挂在父级下，便于验证 meta 合并
 * @returns 使用内存历史的路由实例
 */
const createTestRouter = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: "/",
        component: StubPage,
        children: [
          { path: "local", component: StubPage },
          { path: "daily", component: StubPage, meta: { requiresLogin: true } },
          { path: "collection/:source/:type/:id", component: StubPage },
        ],
      },
    ],
  });

describe("登录门禁路由标记", () => {
  it("标记了 requiresLogin 的页面判定为需要登录", () => {
    expect(isLoginGatedPath(createTestRouter(), "/daily")).toBe(true);
  });

  it("本地页面与带参数的公开详情页不需要登录", () => {
    const router = createTestRouter();
    expect(isLoginGatedPath(router, "/local")).toBe(false);
    expect(isLoginGatedPath(router, "/collection/netease/playlist/123")).toBe(false);
  });

  it("未注册的路径不要求登录", () => {
    expect(isLoginGatedPath(createTestRouter(), "/not-exist")).toBe(false);
  });
});
