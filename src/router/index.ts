import { createRouter, createWebHashHistory } from "vue-router";
import { trackSettingsEntry } from "@/components/settings/back-target";
import { installOnboardingGate } from "@/router/onboardingGate";

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/onboarding",
      name: "onboarding",
      component: () => import("@/pages/Onboarding.vue"),
    },
    {
      path: "/agreement-update",
      name: "agreement-update",
      component: () => import("@/pages/AgreementUpdate.vue"),
    },
    {
      path: "/agreement",
      name: "agreement",
      component: () => import("@/pages/AgreementView.vue"),
    },
    {
      path: "/",
      component: () => import("@/layouts/MainLayout.vue"),
      children: [
        {
          path: "",
          name: "home",
          component: () => import("@/pages/Home.vue"),
        },
        {
          path: "library",
          name: "library",
          component: () => import("@/pages/Library.vue"),
        },
        {
          path: "liked",
          name: "liked",
          component: () => import("@/pages/Liked.vue"),
        },
        {
          path: "history",
          name: "history",
          component: () => import("@/pages/History.vue"),
        },
        {
          path: "download",
          name: "download",
          component: () => import("@/pages/Download.vue"),
        },
        {
          path: "daily",
          name: "daily",
          component: () => import("@/pages/Daily.vue"),
          meta: { requiresLogin: true },
        },
        {
          path: "favorites",
          name: "favorites",
          component: () => import("@/pages/Favorites.vue"),
          meta: { requiresLogin: true },
        },
        {
          path: "cloud",
          name: "cloud",
          component: () => import("@/pages/Cloud.vue"),
          meta: { requiresLogin: true },
        },
        {
          path: "collection/:source/:type/:id",
          name: "collection",
          component: () => import("@/pages/Collection.vue"),
        },
        {
          path: "artist/:source/:id",
          name: "artist",
          component: () => import("@/pages/Artist.vue"),
        },
        {
          path: "artists/local",
          name: "artist-list",
          component: () => import("@/pages/LocalList.vue"),
        },
        {
          path: "albums/local",
          name: "album-list",
          component: () => import("@/pages/LocalList.vue"),
        },
        {
          path: "folders",
          name: "folders",
          component: () => import("@/pages/Folders.vue"),
        },
        {
          path: "stats",
          name: "stats",
          component: () => import("@/pages/Stats.vue"),
        },
        {
          path: "search",
          name: "search",
          component: () => import("@/pages/Search.vue"),
        },
        {
          path: "settings",
          name: "settings",
          component: () => import("@/pages/SettingsPage.vue"),
        },
        {
          path: "plugins/market",
          name: "plugin-market",
          component: () => import("@/pages/PluginMarketPage.vue"),
        },
        {
          path: "streaming",
          component: () => import("@/pages/Streaming/Index.vue"),
          redirect: "/streaming/songs",
          children: [
            {
              path: "songs",
              name: "streaming-songs",
              component: () => import("@/pages/Streaming/Songs.vue"),
            },
            {
              path: "albums",
              name: "streaming-albums",
              component: () => import("@/pages/Streaming/Albums.vue"),
            },
            {
              path: "artists",
              name: "streaming-artists",
              component: () => import("@/pages/Streaming/Artists.vue"),
            },
            {
              path: "playlists",
              name: "streaming-playlists",
              component: () => import("@/pages/Streaming/Playlists.vue"),
            },
          ],
        },
      ],
    },
  ],
});

// 设置页返回按钮需要区分「从分类列表进来」与「直达某个分类」，入口方式跟随路由记录
trackSettingsEntry(router);

// 未完成首启引导或协议版本过期时先把用户挡在引导 / 协议确认页
installOnboardingGate(router);

export default router;
