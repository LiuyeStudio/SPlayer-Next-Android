# Android 移植架构

SPlayer-Next 原本是 Electron 桌面应用：渲染层（Vue 3）通过 `window.api` 调用主进程，主进程再用 Node 能力驱动 Rust 音频引擎。Android 版保留渲染层，把「主进程」换成 Kotlin 原生层 + Capacitor 桥。

## 分层

```
Vue 渲染层（src/，业务代码不改）
        │  window.api  ← 与桌面同一套 shared/types 契约
┌───────┴─────────────────────────────────┐
│ src/platform/android/   TypeScript 适配层 │  把 window.api 语义翻译成原生调用
└───────┬─────────────────────────────────┘
        │  Capacitor 桥（registerPlugin / addListener）
┌───────┴─────────────────────────────────┐
│ android/app/src/main/java/…  Kotlin      │  Media3 播放、MediaStore、文件、HTTP
└─────────────────────────────────────────┘
```

关键决定：**桥接而不是重写**。渲染层有 315 处直接调用 `window.api`，一律不改；Android 启动时由 `installPlatformBridge()`（`src/bootstrap.ts` 首帧前调用）注入一份同形状的实现，桌面路径完全不受影响。

## 能力矩阵

桌面专有能力在 Android 上不实现，但必须「隐藏而不报错」，由 `src/platform/capabilities.ts` 的 `can()` 判定，UI 依据它裁剪入口。

| 能力                           | 桌面 | Android   | 说明                                                             |
| ------------------------------ | ---- | --------- | ---------------------------------------------------------------- |
| 本地曲库 / 歌单 / 播放队列     | ✅   | ✅        | MediaStore 扫描 + JSON 索引快照                                  |
| 音频播放 / 均衡器 / 频谱       | ✅   | ✅        | Media3 ExoPlayer + MediaSessionService                           |
| 后台播放 / 通知栏 / 蓝牙耳机   | ✅   | ✅        | 前台服务                                                         |
| 歌词（内嵌 / 外挂 / 在线）     | ✅   | ✅        | MediaMetadataRetriever + 侧车文件 + 网易云 eapi / AMLL TTML 兜底 |
| Subsonic / Jellyfin / Emby     | ✅   | ✅        | 协议逻辑移植到渲染层，HTTP 走原生 OkHttp                         |
| 在线平台（网易云 / QQ / 酷狗） | ✅   | 网易云 ✅ | 网易云加密链在渲染层用纯 TS 重写；QQ 音乐 / 酷狗仍为阶段二       |
| 桌面歌词 / 提示窗              | ✅   | ✅        | 原生 `SYSTEM_ALERT_WINDOW` 悬浮窗，绘制与计时都在原生侧          |
| 插件                           | ✅   | ✅        | 插件脚本改在 Web Worker 沙箱执行，宿主能力经原生桥下发           |
| 全局快捷键 / MCP / 外部 API    | ✅   | ⛔        | 无宿主环境                                                       |
| 自动更新                       | ✅   | ⛔        | 走应用商店 / APK                                                 |
| 自动混音（PCM 交叉淡化）       | ✅   | ⛔ 阶段二 | 需要 PCM 级接管，Media3 侧需自绘 AudioProcessor                  |
| 听歌识曲 / 云上传              | ✅   | ⛔        | 依赖桌面采集与账号链                                             |

网易云账号在 Android 上走应用内网页登录：`SplayerHttpPlugin.openNeteaseLogin` 启动 `NeteaseLoginActivity` 加载 `music.163.com` 登录页，回传 Cookie 后写入原生 OkHttp 的持久 CookieJar，再用 `login_status` / `account/get` 双向校验。加密所需的 `__csrf` / `MUSIC_U` 从 CookieJar 维护一份只读镜像。QQ 音乐 / 酷狗没有会话，入口按平台隐藏。

## 启动顺序

`src/bootstrap.ts` 只在启动层退出前做「首屏」工作：字体与 logo 解码 → `window.api.window.ready()` → 解析业务模块 → `mountApplication()`（路由就绪 + 挂载 + nextTick）→ 淡出。

播放器初始化（`initPlayer`：系统设置同步、流媒体 store、队列恢复、音量与均衡器回填）改由 `startApplication()` 在启动层退出后执行。原因是原生播放服务绑定、Media3 会话创建与音频特效在真机/模拟器上要数秒，若阻塞挂载就会让启动层长时间停留。

两条兜底：`BOOT_TIMEOUT_MS`（15s）超时把当前阶段写进错误页；任何初始化异常经 `window.api.window.startupFailed()` 渲染成可读的错误页 + 「重新加载」按钮，不再表现为无限加载。

## 原生接口约定

Capacitor 插件按命名空间拆分，Kotlin 与 TS 两侧同名。TS 侧签名是**唯一来源**，位于 `src/platform/android/plugins/`：

| 插件             | TS 契约              | Kotlin 实现                       | 职责                                                  |
| ---------------- | -------------------- | --------------------------------- | ----------------------------------------------------- |
| `SplayerStore`   | `plugins/store.ts`   | `plugins/SplayerStorePlugin.kt`   | 偏好键值、文件读写、目录统计、路径布局                |
| `SplayerHttp`    | `plugins/http.ts`    | `plugins/SplayerHttpPlugin.kt`    | OkHttp 代理：绕过 WebView CORS、持久 Cookie、下载落盘 |
| `SplayerPlayer`  | `plugins/player.ts`  | `plugins/SplayerPlayerPlugin.kt`  | Media3 播放、均衡器、频谱、元数据与封面、系统媒体信息 |
| `SplayerLibrary` | `plugins/library.ts` | `plugins/SplayerLibraryPlugin.kt` | MediaStore 扫描、权限、外挂歌词选择、播放文件物化     |

事件统一走 `addListener`，TS 侧用 `subscribeNativeEvent()` 包装成同步退订函数：`stateChanged` / `position` / `ended` / `error` / `fftData` / `scanProgress`。

适配层（`src/platform/android/adapters/`）只依赖 `plugins/` 与 `@shared/types`，不直接触碰业务组件。

## 桌面歌词浮窗

浮窗是原生 `TYPE_APPLICATION_OVERLAY` 视图（`overlay/LyricOverlayView.kt`），渲染层只下发歌词、样式快照与播放锚点，绘制与计时全在原生侧：

- 控制条跟随 `align`：横排图标行靠左 / 居中 / 靠右，竖排图标列贴在歌词列让位后的那一侧；窗口是 `wrap_content`，两者谁宽按谁测量，按钮行不会被裁
- 锁定态整窗追加 `FLAG_NOT_TOUCHABLE`（`syncTouchable()` 在窗口挂上之后通过 `updateViewLayout` 提交），落在歌词上的触摸全部穿透到下层应用，位置固定、控制条收起；浮窗自己收不到事件，解锁只能回到 App 的「锁定窗口」开关，渲染层的 deep watch 会立刻把 `locked: false` 推下来
- 逐字推进按帧调度（`Choreographer.postFrameCallback`），进度是**连续像素**而非整字切换：`overlay/ProgressTextView.kt` 把 `ratio × 排版总长` 映射成分界像素，`onDraw` 里先整段画未播放色、再 `clipPath` 裁剪后画一遍已播放色，横排按行拼矩形、竖排按 y 裁；只有分界像素变化 ≥1px 才 `postInvalidateOnAnimation`，同一行内不 `setText`、不重排，逐帧零分配；行号用二分查找定位
- 播放锚点只进不退：5Hz 推送落后本地插值时保持旧锚继续外插（`ANCHOR_SEEK_TOLERANCE_MS` 内），真正 seek 才换锚，避免高亮回跳
- 竖排 `doubleLine` 显示两列（当前行 + 下一行），无歌词时歌名一列、作者一列；两列各自按列高收缩字号
- `SplayerLyricOverlay.getPerfStats` 返回帧数 / 掉帧数 / 富文本刷新次数 / 行切换次数，用于量化逐字推进开销

## 目录

```
src/platform/
  index.ts               安装桥接（bootstrap.ts 调用）
  detect.ts              运行环境判定
  capabilities.ts        能力表 + can()
  android/
    native.ts            registerNativePlugin / subscribeNativeEvent
    types.ts             AppApi 等派生类型
    api.ts               组装 window.api
    plugins/             原生桥签名（唯一来源）
    adapters/            window.api 各分组实现
    adapters/streaming/  Subsonic / Jellyfin / Emby 协议实现
    core/                配置、缓存、统计、主题等纯 Web 侧实现
vite.config.android.ts   Capacitor 专用 web 构建（dist-android）
capacitor.config.ts      webDir / androidScheme
android/                 Capacitor 生成的 Gradle 工程
```

## 原生注册

`android/app/src/main/java/com/splayer/next/MainActivity.java` 在 `super.onCreate` 之前注册四个插件（`SplayerStorePlugin`、`SplayerHttpPlugin`、`SplayerPlayerPlugin`、`SplayerLibraryPlugin`），`capacitor.plugins.json` 保持空数组。

`AndroidManifest.xml` 额外声明播放服务，供通知栏/锁屏控制：

```xml
<service
    android:name="com.splayer.next.plugins.SplayerPlaybackService"
    android:exported="false"
    android:foregroundServiceType="mediaPlayback">
    <intent-filter>
        <action android:name="androidx.media3.session.MediaSessionService" />
    </intent-filter>
</service>
```

## 构建

```bash
corepack pnpm install
corepack pnpm android:build    # vite 构建 web 资源到 dist-android
corepack pnpm android:sync     # 构建 + cap sync android
corepack pnpm android:open     # Android Studio 打开 android/ 工程
corepack pnpm android:run      # 构建 + 同步 + 装到已连接设备
```

本机实测可用的完整链路（SDK 与 Gradle 均不在 PATH 上）：

```bash
export ANDROID_HOME='D:\Soft\.build\android-sdk'
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export JAVA_HOME='C:\Program Files\Java\jdk-21.0.11'   # 默认 java 是 26，AGP 不接受
cd android && 'D:\Soft\.build\gradle-9.8.2\bin\gradle.bat' :app:assembleDebug
# 产物 android/app/build/outputs/apk/debug/app-debug.apk
```

- `webDir` 为 `dist-android`，与桌面产物 `out/` 隔离；桌面命令（`pnpm dev` / `pnpm build`）保持原样
- 本机 SDK：`platforms;android-37.0`、`build-tools;37.0.0`、`platform-tools`；`android/local.properties` 已写 `sdk.dir`
- **不要 apply `kotlin-android`**：AGP 9.4.1 内置 Kotlin 支持并已注册 `kotlin` 扩展，再 apply 会报 `Cannot add extension with name 'kotlin'`。Kotlin 任务由 AGP 直接提供（`compileDebugKotlin`）
- `gradlew` 在本机下载发行版会 `Connect timed out`（services.gradle.org 重定向），用已安装的 `D:\Soft\.build\gradle-9.8.2` 代替，版本与 wrapper 一致（9.8.2）
- 本机无模拟器、无已连接设备，也未开启硬件虚拟化，因此只做到「编译 + 打包 + 类型检查」验证，未做真机运行
