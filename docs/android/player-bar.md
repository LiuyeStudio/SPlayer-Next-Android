# 移动端底部播放条

本文档记录 Android（Capacitor WebView）底部播放条的重做形态：极简三段式布局、队列入口的复用方式、间距与高度取值，以及需要在 shell 侧跟进的事项。

## 背景与目标

原紧凑条在手机上堆了两排内容：`PlayerControls compact`（上一首 / 播放 / 下一首）+ 曲名 + 收藏 + 更多菜单 + 时间 + 拖拽进度条 + `Toolbar`（一整排功能图标），远超拇指区能承载的密度。重做后只保留「封面 + 曲名歌手 + 播放 + 队列」四块，其余入口收进全屏播放页；播放键在队列（列表）键左侧，与全屏播放页控制条的主播放键方位一致。

```
[封面 44]  [曲名 / 歌手 两行截断]  [播放/暂停 44] [队列]
────────────────────────────────────────────────
3px 非交互进度线
```

## 生效范围

`src/components/player/PlayerBar.vue` 仍按 `useCompactLayout` 分流：`appearance.layoutMode === "floating"` 或 `isCompact`（`max-width: 1023.98px`，Android 恒真）走紧凑分支，其余走桌面网格分支。紧凑分支的内容整体搬进 `src/components/player/CompactPlayerBar.vue`，`PlayerBar.vue` 只保留 `v-if` 分流与桌面分支，避免单文件继续膨胀。

桌面分支（默认模式的 `grid-cols-[1fr_auto_1fr]`、顶部悬浮拖拽进度条、收藏与更多菜单）保持原样，未做任何改动。

## 布局与间距

| 元素             | 取值                     | 说明                                             |
| ---------------- | ------------------------ | ------------------------------------------------ |
| 整条左右内边距   | `px-4`                   | 16px，避免拇指贴边误触                           |
| 内容块之间       | `gap-3`                  | 12px，封面 / 文本块 / 右侧按钮组三段各自独立间隔 |
| 右侧两个按钮之间 | `gap-3`                  | 12px，播放键与队列键不粘连                       |
| 行高             | `min-h-16` + `h-full`    | 内容行不低于 64px，实际高度随插槽                |
| 封面             | `size-11` + `rounded-lg` | 44×44，圆角 8px                                  |
| 播放键           | `:size="44"` + `circle`  | 44×44 圆形，唯一主操作                           |
| 进度线           | `h-[3px]`                | 3px，贴在条子最底部                              |

条内没有 `-my-1` 之类的负边距，也没有元素重叠；封面、文本块、按钮组都是独立块级节点，间隔全部由 `gap` 与 `px` 承担。

高度用 `h-full` + `min-h-16` 而不是写死 `h-16`：当前 shell 把播放条插槽放在固定 80px 的 footer 里（`docs/android/shell-settings.md`），写死 64 会在下方留出 16px 空白；`min-h` 保证在更矮的插槽里也不会被压扁。

## 封面取值

只取 300px 缩略图 `track.cover`，与 `PlayerCover.vue` 的取值口径一致（`media.track ?? status.currentTrack`），不使用 `coverOriginal`——44px 的方块没必要为一张原图解码并常驻内存。

封面容器带 `data-player-cover="bar"`，与 `TrackInfo.vue`、`PlayerCover.vue` 的标记同名，因此点封面或点文本块都会走 `setPlayerExpanded(true)`（`src/services/playerTransition.ts`），在支持 View Transition 的设备上复用封面共享元素过渡，不支持时直接置 `status.isPlayerExpanded`。

## 队列入口

紧凑条没有新建队列 UI，复用状态栏既有的「外层队列」通路，与 `src/components/player/Toolbar.vue` 里的常规播放列表气泡完全一致：

- 开关：`status.outerQueueOpen`（`v-model:open`）
- 容器：`SPopover`，`trigger="click"`、`side="top"`、`:side-offset="12"`，`content-class` 限制为 `w-[min(18rem,calc(100vw-2rem))] h-[min(60vh,520px)]`
- 面板：`src/components/list/QueuePopover.vue`，`@close` 回写 `status.outerQueueOpen = false`

选它而不是 `FullPlayer/shared/QueuePanel.vue` 的原因：后者是宽屏行内列 + 窄屏底部抽屉两套形态，样式依赖 `--s-cover` 主题变量（全屏播放器内部使用），在浅色主题的播放条上会出现白底白字；同时它属于全屏播放页目录，正在并行改造。`QueuePopover` 自带头部（标题 / 数量 / 定位当前曲 / 清空 / 关闭）、虚拟列表与拖拽排序，播放条直接复用即可。

## 播放按钮

唯一主操作，`type="primary"` + `variant="secondary"`（`bg-primary/16 text-primary`），与 `PlayerControls` 的主播放键同一套配色，`circle`、`ripple`、`:size="44"`，`isLoading` 时显示加载态。点击走 `core/player` 的 `togglePlay()`。

播放键在 DOM 中先于队列键，视觉上位于队列（列表）键左侧。两个按钮各带一个稳定钩子，便于脚本核对顺序：`[data-player-bar-toggle]`（播放/暂停）与 `[data-player-bar-queue]`（队列）。在窄屏（`max-width: 1023.98px`）下取两者的 `compareDocumentPosition` 应为 `DOCUMENT_POSITION_FOLLOWING`（播放键在前），或比较 `getBoundingClientRect().left` 时播放键更小。

## 进度线

条子最底部一条 3px 的只读线：底色 `bg-on-surface/15`，填充 `bg-primary`，宽度按 `status.progress` 百分比推进。不可拖拽、没有时间文字、没有气泡提示——跳转与精确进度交给全屏播放页。拖拽进度条、`PlayerTimeInfo`、收藏、更多菜单、倍速等入口已从紧凑条移除。

## 需要 shell 侧跟进

- `src/layouts/MainLayout.vue` 里 `playerBarInnerClass` 的 default 分支仍是 `h-20`（80px），主区底部留白是 `mb-[calc(5rem+env(safe-area-inset-bottom))]`。要让整条精确落在 64px，需要把 footer 改成 `h-16`、底部留白改成 `4rem`；本次改动范围不包含布局目录。
- 安全区由外层 wrapper 的 `pb-[env(safe-area-inset-bottom)]` 统一承担，紧凑条内部不再重复声明，否则会出现双倍手势条留白。
- 浮动模式（`layoutMode === "floating"`）也会渲染紧凑条，其外壳是 `rounded-full` 的玻璃胶囊；圆角胶囊里贴底显示 3px 直边进度线属于可接受降级，若要完全贴合需要在浮动外壳内单独留出底部内边距。
