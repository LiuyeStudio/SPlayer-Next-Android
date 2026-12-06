# 移动端页面与列表适配

本文档记录「页面与列表」分区在 Android（Capacitor WebView）上的适配方案：断点约定、栅格与间距、安全区、滚动容器、触摸交互、能力门控，以及尚未覆盖的遗留项。

## 断点与实现方式

- 断点统一取 `1023.98px`，与 `src/composables/useResponsiveLayout.ts` 的 `isCompact` 完全一致；UnoCSS 侧对应预设断点 `compact`（1024px），写作 `lt-compact:*`（max-width 变体），因此媒体查询与 `isCompact` 不会出现临界值错位。
- 静态布局（间距、字号、列数、显隐）一律用 `lt-compact:*` 原子类，无需 JS，桌面端零副作用。
- 需要参与计算的布局（列表行高、虚拟滚动高度、栅格列数、弹窗留白）才用 `isCompact`，见 `SongList.vue`、`CoverList.vue`。

## 页面骨架

所有页面遵循同一骨架：

```
<div class="s-safe-page flex flex-col h-full">   <!-- 页面根：安全区 -->
  顶栏（shrink-0，px-5 → lt-compact:px-4，标题 text-3xl → lt-compact:text-2xl）
  内容区（flex-1 min-h-0，内部由 SVirtualList / 页面内滚动容器承担滚动）
</div>
```

- `s-safe-page`：在 `src/styles/mobile.css` 的 `@media (max-width: 1023.98px)` 内给根节点加 `padding-top/bottom: env(safe-area-inset-*)`。
- Home、Stats 这类整页滚动的页面额外用 `s-page-scroll`（`overscroll-behavior: contain`），滚动发生在页面内独立容器，`html/body` 由全局样式锁死 `overflow: hidden`，因此不会整页抖动、也不会触发 WebView 的链式下拉。
- 列表滚动统一由 `SVirtualList` 承担，其滚动容器带 `overscroll-contain`。

## 栅格与间距

- `CoverList`：窄屏把 `minSize` 上限压到 104px、`gap` 上限 16px、`paddingX` 上限 12px，手机上稳定 3 列；桌面仍按调用方传入的 `minSize/gap/paddingX` 计算，列数公式不变。
- Home 快捷入口 `grid-cols-4 → lt-compact:grid-cols-2`，「继续聆听」`grid-cols-3 → lt-compact:grid-cols-1`；Collection/Artist 头部封面 `size-40 → lt-compact:size-28`，标题同步降到 `text-xl`。
- Stats：`StatsHeatmap` 的两列/三列布局在窄屏收成单列（`lt-compact:grid-cols-1`，音质卡片 `lt-compact:col-span-1`），图表 SVG 用百分比坐标因此自适应宽度；`StatsOverview`/`StatsTopList` 原有 `md:`/`xl:` 断点在窄屏已是单列，未改动。
- Folders：左侧 `w-64` 目录树在窄屏改为「上方定高 11rem 目录树 + 下方列表」（`lt-compact:flex-col`），避免 320px 宽度下右侧列表被挤到不可用。

## 触摸交互

- 触摸目标 ≥44px：`FolderManager` 行 `lt-compact:py-2.5`、删除按钮 `lt-compact:size-11`；`SongList` 收藏按钮 `:size="isDenseRow ? 40 : 28"`；`DownloadList` 进度条 `lt-compact:h-2.5`；`CoverCard` 播放按钮 `lt-compact:size-11` 且在窄屏常显（`group-hover` 在触摸设备不可触发）。
- 长按代替右键：`SContextMenu` 底层是 reka-ui 的 `ContextMenuTrigger`，其 `pointerdown` 已对 touch/pen 起 `pressOpenDelay` 计时（默认 700ms）。`SongList` 通过 `:press-open-delay="500"` 缩短长按时长，并在行的 `pointerdown`（`pointerType !== "mouse"`）中把 `contextTrack` 指向手指下的行，再吞掉紧随的 `click`，因此长按弹出的是同一套右键菜单。桌面鼠标 `pointerType === "mouse"` 不触发计时，右键菜单行为不变。
- 长按图片/歌曲行的系统「保存图片」「选择文本」菜单由 `mobile.css` 的 `-webkit-touch-callout: none` 抑制。

## 弹窗全屏化

`src/components/ui/SDialog.vue` 只补了四个标记属性（`data-dialog-content` 已有，新增 `data-dialog-header` / `data-dialog-body` / `data-dialog-footer` / `data-dialog-close`），全屏样式集中在 `mobile.css`：

- 窄屏下 `data-dialog-content` 固定为 `100vw × 100dvh`，去掉圆角与边框，覆盖 `width`/`height`/`top` 内联样式；
- 头部与关闭按钮让开 `safe-area-inset-top`，内容与 footer 让开 `safe-area-inset-bottom`；
- 关闭按钮强制 44×44px。

因此 `src/components/modals/**` 的 19 个对话框（全部基于 `SDialog`）自动获得全屏形态，逐个文件无需改动；`QrLoginPanel` 是面板而非弹窗，随 `LoginDialog` 一起全屏。

## 软键盘

`src/composables/useKeyboardInset.ts`：用 `visualViewport` 的 `height/offsetTop` 与 `window.innerHeight` 差值估算键盘遮挡高度（阈值 80px），桌面端恒为 0，卸载时解绑监听。

- `SongList` 把该值加进虚拟列表的 `padding-bottom`，搜索过滤后最后一行不会被键盘盖住；
- `Search` 页根节点用同一数值作 `padding-bottom`；
- 顶点方案仍是 `index.html` 的 viewport 加 `interactive-widget=resizes-content` 与 `viewport-fit=cover`，属 shell 分区，本次未改动（见遗留问题）。

## 在线能力门控

`can()` 来自 `src/platform/capabilities.ts`。策略统一为「页面保留 + 内容区显示不可用提示」，只有 tab 级入口才隐藏：

| 页面      | 门控能力                     | 处理                                                             |
| --------- | ---------------------------- | ---------------------------------------------------------------- |
| Daily     | `onlinePlatform`             | 顶栏整块隐藏，内容区显示 `CapabilityUnavailable`                 |
| Favorites | `onlinePlatform`             | 顶栏保留（含 tab），内容区显示不可用提示                         |
| Cloud     | `cloudUpload`                | 顶栏（播放全部/上传）隐藏，内容区显示不可用提示                  |
| Liked     | `onlinePlatform`             | 在线 tab 从 tab 列表中移除，持久化的 `online` 状态回落为 `local` |
| Search    | `onlinePlatform` / `plugins` | 平台切换与结果分类隐藏；两者都不可用时整页提示                   |
| Download  | `download`                   | 列表区显示不可用提示（Android 上该能力为 true，属跨平台兜底）    |

被隐藏的在线入口清单：首页推荐/雷达/新碟（`onlinePlatform` 数据为空时整段不渲染，属既有逻辑）、Daily 日历与更多菜单、Favorites 三个 tab 的内容、Cloud 上传/容量条/更多菜单、Liked 在线喜欢、Search 平台切换与插件来源、Streaming 单曲「喜欢」依赖的在线订阅按钮（`subscribe.available` 既有判断）。

`onlinePlatform` 与 `plugins` 现已在 Android 上置为 `true`（网易云由渲染层实现、插件由 Web Worker 执行），因此上表的在线门控在 Android 上不再触发，保留判定的意义仅限于「在线数据为空时整段不渲染」这类既有逻辑

`fileAssociation` 在 Android 上仍为 `true`，且页面内没有「打开方式/关联」入口（该入口只存在于设置分区），因此页面侧无改动；`DownloadList` 的「打开文件夹」按钮改用 `platform === "desktop"` 判断，因为 Android 侧 `system.showInExplorer` 是空实现。

## 列表组件

- `SongList`：窄屏强制紧凑行（56px），只保留序号/封面/标题-艺术家/收藏/更多，专辑、时长、大小列 `lt-compact:hidden`；单击即播放（避免 hover 播放按钮在触摸下不可达）。
- `CoverList`：见「栅格与间距」。
- `CoverCard`：窄屏播放按钮常显 44px。
- `DownloadList`：窄屏压缩列宽、进度条加粗、隐藏大小与时长列。
- `QueuePopover`：行高 `lt-compact:h-14`、删除按钮常显；窄屏的「底部抽屉」形态需要 `SPopover` 宿主支持，宿主位于 `src/components/player/Toolbar.vue`（player 分区，本次未改），因此抽屉化留待该分区配合。
- `DetailCover`：纯图片组件，尺寸完全由调用方给出，Collection/Artist 已在窄屏改小尺寸，组件本身无需改动。

## 桌面零回归

- 所有样式改动都在 `lt-compact:` 变体或 `mobile.css` 的 `(max-width: 1023.98px)` 媒体查询内。
- 所有 JS 分支都以 `isCompact` 为前提（默认 false），或只在 `pointerType !== "mouse"` 时生效。
- `SContextMenu` 新增的 `pressOpenDelay` 默认值 700 与 reka-ui 原默认一致，未传该 prop 的调用方行为不变。
