import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.splayer.next",
  appName: "SPlayer",
  webDir: "dist-android",
  android: {
    // 流媒体服务器可能仍是 http，需要放行混合内容
    allowMixedContent: true,
  },
  server: {
    androidScheme: "https",
  },
};

export default config;
