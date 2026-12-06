# 移动端全屏播放页（双页结构）

Android 版沿用桌面渲染层，桌面全屏播放页在手机上会把封面、歌词、控制挤在同一屏。这里把窄屏（`isCompact`）单独分流到一套「封面页 + 右滑进入歌词页」的双页布局，桌面四种布局保持原样。

## 文件

| 文件                                                                  | 作用                                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `src/components/player/FullPlayer/layouts/mobile/MobileLayout.vue`    | 外壳：顶栏、圆点指示器、Pager、队列抽屉                                  |
| `src/components/player/FullPlayer/layouts/mobile/MobilePager.vue`     | 横向 Pager 与手势判定                                                    |
| `src/components/player/FullPlayer/layouts/mobile/MobileCoverPage.vue` | 封面页                                                                   |
| `src/components/player/FullPlayer/layouts/mobile/MobileLyricPage.vue` | 歌词页                                                                   |
| `src/components/player/FullPlayer/index.vue`                          | 新增 `activeLayout`，窄屏改用 `MobileLayout`                             |
| `src/components/player/FullPlayer/shared/PlayerTopBar.vue`            | 右簇包进 `<slot name="right">`，插槽未提供时渲染原有布局选择器与窗口按钮 |

复用而不重写：`PlayerCover`、`PlayerLyric`、`PlayerTopBar`、`Toolbar`、`PlayerControls`、`QueuePanel`、`SSlider`、`SMarquee`。

## 双页与手势

页面顺序为 `[歌词页, 封面页]`，初始索引 `1`（封面页）。因此**手指向右拖动 = 切到歌词页**，向左拖回封面页；顶部圆点指示器可直接跳页，封面页的歌词预览也是进入歌词页的入口。

`MobilePager` 用 pointer 事件自行实现位移，不使用 CSS `scroll-snap`：

- 根元素 `touch-action: pan-y`：浏览器只处理纵向平移，横向手势交给脚本
- 轴向锁定：`|dx| > |dy| * 1.2` 且 `|dx| > 8px` 才接管（`locked`）；反向成立（纵向位移超过 8px）时标记 `rejected` 并把后续事件完整让给 `index.vue` 的下滑收起（`DRAG_START_ZONE = 96`）与歌词滚动
- 只有锁定横滑后才 `preventDefault()` 并 `setPointerCapture()`，未锁定前不干扰任何默认行为
- 释放结算：位移超过容器宽度的 25%，或速度超过 0.35 px/ms 即翻页，否则回弹；翻页动画 `transform 260ms cubic-bezier(0.32, 0.72, 0, 1)`
- 拖动过程中轨道 `translateX(calc(-index * 50% + dragPx))` 跟随手指，越界时有 0.32 阻尼
- 起手落在 `[data-pager-ignore]` 内部的元素（进度条及其容器）时整个手势不接管，避免拖进度条变成翻页；`SSlider` 额外加 `touch-none` 防止浏览器抢走指针
- 横滑结束后落在子元素上的误触点击由根节点 capture 阶段的 `swiped` 标志吞掉，避免滑一下同时触发歌手跳转或歌词页跳转

切页只改变 `translateX`，两个页面始终挂载，歌词引擎不会重建；歌词页通过 `PlayerLyric` 的 `visible` 在非当前页时 `freeze()`，回到歌词页时先补推当前时间再 `resume()`。

## 封面页

自上而下：顶栏安全区占位 → 封面 → 曲名/歌手 → 2 行歌词预览 → 进度 → 操作区。左右内边距统一 20（`px-5`），区块间距 16 / 12，底部安全区外加 12。

- 顶栏占位 `calc(env(safe-area-inset-top) + 3.5rem)`，与 `PlayerTopBar` 的 `min-h-14` 对齐
- 封面：`min(46vh, 78vw)` 正方形，`rounded-2xl`，居中；窗口高度小于 640px 时收紧为 `min(40vh, 70vw)`
- 曲名 `SMarquee fit`（单行滚动），歌手按 `/` 分隔并可点击跳转（非本来源需有真实 id）
- 歌词预览固定 `h-13`（52px）两行：当前行 `text-cover` + 下一行 `text-cover/40`，`truncate` 不做滚动；当前行索引由 `findLyricIndex(parsedLyric, position + lyricOffsetMs)` 得到，无歌词时显示「暂无歌词 / 歌词加载中」。不使用 `PlayerBarLyric`，因为它依赖 `media.lyricIndex`，而该字段目前没有写入方
- 进度与操作区不在页面内，统一由 `MobileLayout` 末尾的 `MobileControls` 提供（见下节），封面页只负责封面、曲目与歌词预览
- 队列抽屉由 `MobileLayout` 渲染 `QueuePanel`（窄屏 `Teleport` 到 `body` 的底部抽屉），因此 Toolbar 的队列按钮在移动端仍有效

窗口高度小于 600px（640×360 这类横屏小窗）时改为左右分栏：左列封面 `min(46vh, 46vw)`，右列依次是曲目、歌词预览，区块间距 8。

## 底部控制条

`MobileControls.vue` 是歌词页与封面页共用的唯一控制条，翻页时完全静止，包含两行：

- 进度行：`useTimeFormat` 的两个时间（点击切换显示格式）+ `SSlider`（`step=100`，拖放结束经 `snapToNearestLyric` 后 `seek`），加 `data-pager-ignore` 让手势不触发翻页
- 按钮行：`grid grid-cols-[1fr_auto_1fr] items-center`，左格里是收藏（`useFavorite`，不可收藏时留 36px 占位，`justify-self-start`），中间格是 `PlayerControls compact`（洗牌 30 / 上一首 32 / 播放 44 / 下一首 32 / 循环 30，对称，因此播放键落在行的几何中心），右格是 `Toolbar cover compact`（队列 36 + 更多 36，`justify-self-end`）
- 三方列宽相等（各 `1fr`），所以**播放键始终居中**：实测 393dp 与 360dp 宽度下播放键中心与行中心偏差均为 0；窄屏列间距为 0，避免两侧内容把中间挤偏
- `Toolbar` 的 `compact` 模式隐藏音质胶囊与音量气泡、按钮固定 36px，保证底部只出现图标；音效、倍速、AB 循环、自动关闭仍从「更多」进入
- 窄屏按钮统一 `white-space: nowrap`（`mobile.css`），空间不足时截断而不是换行撑破按钮高度

## 尺寸预算

| 尺寸              | 内容                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| 390×844（竖屏）   | 顶栏 80 + 封面 304 + 曲目 44 + 预览 52 + 进度 24 + 操作区 44 + 底部 36 ≈ 584，余量由 `justify-between` 吸收，不裁切 |
| 390×640（矮竖屏） | 封面收紧到 256，总计 ≈ 536，余 104                                                                                  |
| 640×360（横屏）   | 右列 56 + 44 + 52 + 24 + 44 + 间距 ≈ 240，左列封面 165.6，均小于 360 / 640                                          |

操作区宽度：收藏 36 + `PlayerControls` 172 + `Toolbar`（队列 + 更多，各 36）74 ≈ 282，小于 390 与 360 宽度下的可用宽度（350 / 320）；360dp 下中间格两侧各 74，正好容纳右侧 74，播放键仍居中。

## 验证

```bash
corepack pnpm typecheck:web
corepack pnpm exec prettier --check "src/components/player/**/*.vue" "docs/android/player-ui.md"
corepack pnpm exec eslint "src/components/player/**/*.vue"
```

真机检查清单：封面↔歌词页双向滑动；顶部下滑仍能收起全屏页；歌词页纵向滚动不触发翻页；进度条拖动不翻页；队列抽屉与更多菜单可打开；`env(safe-area-inset-*)` 生效后底部不贴边。

## 已知取舍

- `PlayerControls` 内部按钮固定 `type="primary"`，在封面主题下是主色图标而非 `text-cover`，若视觉验收要求统一需改动该组件（不在本次允许范围）
- 顶栏右侧「更多」只提供「播放设置 / 歌词设置」两个入口，音效、倍速、AB 循环仍从底部 `Toolbar` 的更多菜单进入，避免同一页面挂载两份对话框
- 封面尺寸在矮窗与横屏下偏离 `min(46vh, 78vw)`，是为满足「不重叠、不裁切」而做的收缩

## 桌面歌词浮窗

浮窗由原生 `LyricOverlayView`（`TYPE_APPLICATION_OVERLAY`）绘制，渲染层只负责推歌词与样式：

| 交互 | 行为                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------- |
| 拖动 | 按下后位移超过 4dp 即进入拖动，不再要求长按；位置随手指实时移动并夹在屏幕内，抬手写入 `splayer_lyric_overlay` |
| 单击 | 显示控制条（锁定 / 关闭），2.5 秒后自动隐藏                                                                   |
| 双击 | 切换锁定；锁定后不再响应拖动与控制条，但窗口仍接收触摸，因此**双击可解锁**                                    |

锁定只去掉 `FLAG_NOT_FOCUSABLE` 之外的触摸拦截，不再加 `FLAG_NOT_TOUCHABLE`：Android 无法同时做到「点击穿透」和「接收双击」，这里选择保留解锁入口。窗口带 `FLAG_LAYOUT_IN_SCREEN`，`x / y` 与 `MotionEvent.rawX / rawY` 同一坐标系，拖动夹紧才不会因为状态栏偏移而算错。

已知限制：锁定后浮窗覆盖的那一小块区域不再把点击透传给下层应用。
