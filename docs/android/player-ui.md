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

自上而下：顶栏安全区占位 → 封面 → 曲名/歌手 → 3 行歌词预览 → 进度 → 控制 → 功能。左右内边距统一 20（`px-5`），区块间距 16 / 12，底部安全区外加 12。

- 顶栏占位 `calc(env(safe-area-inset-top) + 3.5rem)`，与 `PlayerTopBar` 的 `min-h-14` 对齐
- 封面：`min(46vh, 78vw)` 正方形，`rounded-2xl`，居中；窗口高度小于 640px 时收紧为 `min(40vh, 70vw)`
- 曲名 `SMarquee fit`（单行滚动），歌手按 `/` 分隔并可点击跳转（非本来源需有真实 id）
- 歌词预览固定中间 3 行：窗口高度恒为 `lyricLineHeight * 3`，当前行 `text-cover` + `line-clamp-2`，上下两行 `block truncate` 并套 `opacity-45 blur-[2px]`，当前行折成两行时由 `fitPreviewRows` 少渲染一句相邻歌词，视觉行数仍是 3；窗口由 `buildPreviewWindow(parsedLyric, position + lyricOffsetMs, 3)` 按播放时间选取，时间落在相邻两句之间的空档（下一句 `startTime` 减上一句 `endTime` ≥ `INTERLUDE_GAP_MS`，即 3 秒，或两句之间夹着解析后仍存在的空白行）时中间一行换成等待点 `···`，上下两行是空档前后的两句，空档不足 3 秒的换句停顿不出点，仍在上一句演唱区间内也不提前出点；无歌词时显示「暂无歌词 / 歌词加载中」。不使用 `PlayerBarLyric`，因为它依赖 `media.lyricIndex`，而该字段目前没有写入方
- 进度与操作区不在页面内，统一由 `MobileLayout` 末尾的 `MobileControls` 提供（见下节），封面页只负责封面、曲目与歌词预览
- 队列抽屉由 `MobileLayout` 渲染 `QueuePanel`（窄屏 `Teleport` 到 `body` 的底部抽屉），因此 Toolbar 的队列按钮在移动端仍有效

窗口高度小于 600px（640×360 这类横屏小窗）时改为左右分栏：左列封面 `min(46vh, 46vw)`，右列依次是曲目、歌词预览，区块间距 8。

## 底部控制条

`MobileControls.vue` 是歌词页与封面页共用的唯一控制条，翻页时完全静止，自上而下三行：

- 进度行（`data-mobile-progress`）：`useTimeFormat` 的两个时间（点击切换显示格式）+ `SSlider`（`step=100`，拖放结束经 `snapToNearestLyric` 后 `seek`），加 `data-pager-ignore` 让手势不触发翻页；时间宽度、字号、拇指与视觉与三行改造前完全一致
- 控制行（`data-mobile-controls`，`min-h-16` = 64px）：`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center`。左格播放顺序按钮 44px（`cyclePlayMode()` 单键三态，图标随 `repeatMode` / `shuffleMode` 变化，FM 与心动模式下改为对应动作，`justify-self-start`）；中格 `PlayerControls large`（上一首 48 / 播放 56 / 下一首 48，`gap-3`，图标按按钮尺寸一半自动放大，`justify-self-center`）；右格播放列表按钮 44px（开关 `status.fullQueueOpen`，抽屉由 `MobileLayout` 渲染，`justify-self-end`）
- 功能行（`data-mobile-actions`，`min-h-12` = 48px，`justify-between` + `flex-wrap` + `gap-x-2`）：评论（`status.showComments(track)`）、收藏（`useFavorite`，不可收藏时隐藏）、下载（`settings.system.download.enabled` 时出现）、桌面歌词（`window.api.window.toggleDesktopLyric()`）与 `Toolbar cover compact spread` 的「更多」/ FM，尺寸统一 40px（≥40dp 触控目标）；`Toolbar` 传 `spread` 后根元素 `display:contents`，它内部的两个按钮同样是功能行的直接 flex 子项，因此「相邻间距永远相同」由 `space-between` 均分剩余空间保证，而不是写死的 `gap`；首个按钮贴左边缘、末个贴右边缘，位置不随数量变化移动；`gap-x-2` 只是间距下限（多出的空间仍交给 `space-between` 均分），`flex-wrap` 只在入口多到一行放不下时换行，避免把首尾挤出边缘
- 两侧 `1fr` 等宽、中间 `auto`，且 `PlayerControls` 内部 prev / play / next 左右对称（48 + 56 + 48，两侧内距与间距相同），因此**播放键中心恒等于控制行中心，也就是屏幕水平中心**，与两侧按钮内容多少无关
- `Toolbar` 的 `compact` 模式隐藏音质胶囊与音量气泡，并新增可选 `size`（显式像素）、`showQueue`、`extraItems`、`spread`：功能行传 `size=40`、`showQueue=false`（队列按钮挪到控制行）、`spread`（根元素 `display:contents`，按钮并入功能行的均分），`extraItems` 追加「播放设置 / 歌词设置」，顶栏因此不再需要三点按钮，同页只有一个「更多」入口
- 音效、倍速、AB 循环、自动关闭仍从「更多」进入
- 窄屏按钮统一 `white-space: nowrap`（`mobile.css`），空间不足时截断而不是换行撑破按钮高度

## 尺寸预算

| 尺寸              | 内容                                                                                                                             |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 393×852（竖屏）   | 顶栏 80 + 封面 304 + 曲目 44 + 预览 102（3 行 × 34）+ 底部三行 188（进度 24 + 8 + 控制 64 + 8 + 功能 48 + 底部 36）≈ 718，余 134 |
| 393×640（矮竖屏） | 封面收紧到 256，预览仍 102：总计 ≈ 670，超出部分被 Pager 的 `overflow-hidden` 裁掉（封面下缘先被裁），三行控制条尺寸不变         |
| 640×360（横屏）   | `max-height: 600px` 走左右分栏，右列 曲目 44 + 预览 102 + 底部三行 188 ≈ 334，左列封面 165.6                                     |

功能行宽度：可用宽 = 屏宽 - 40（`px-5`），320dp 下为 280、360dp 下为 320、393dp 下为 353。功能行最宽组合是 6 个 40px 按钮（评论 / 收藏 / 下载 / 桌面歌词 / FM / 更多，`Toolbar` 的 `spread` 让后两个也并入本行）：合计 240，5 个间距由 `space-between` 均分——320dp 下剩 40 → 每个 8（正好是 `gap-x-2` 的下限），360dp 下剩 80 → 16，393dp 下剩 113 → 22.6；无 FM 时 5 个按钮合计 200，320dp 下每个 20、360dp 下 30；最窄组合（关下载、无 FM）4 个按钮合计 160，320dp 下每个 40。**320dp / 360dp / 393dp 都不会溢出**；只有入口继续增加（一行放不下）时 `flex-wrap` 才把末尾入口折到第二行，而不是让首尾离开边缘或让按钮互相重叠。

## 验证

```bash
corepack pnpm typecheck:web
corepack pnpm exec prettier --check "src/components/player/**/*.vue" "src/utils/lyric/**/*.ts" "docs/android/player-ui.md"
corepack pnpm exec eslint "src/components/player/**/*.vue" "src/utils/lyric/**/*.ts"
corepack pnpm exec vitest run src/utils/lyric
```

真机检查清单：封面↔歌词页双向滑动；顶部下滑仍能收起全屏页；歌词页纵向滚动不触发翻页；进度条拖动不翻页；队列抽屉与更多菜单可打开；`env(safe-area-inset-*)` 生效后底部不贴边。

## 已知取舍

- `PlayerControls` 内部按钮固定 `type="primary"`，在封面主题下是主色图标而非 `text-cover`，若视觉验收要求统一需改动该组件（不在本次允许范围）
- 顶栏右侧不再渲染三点按钮，只留 44px 空占位：`PlayerTopBar` 的 `#right` 插槽没有内容时会回落到默认的布局切换与窗口按钮，移动端这两种入口都没有意义；「播放设置 / 歌词设置」并入底部功能行「更多」菜单（`side="top" align="end"`），一页只有一个「更多」入口，代价是设置入口从顶栏挪到了第三行右端
- 封面尺寸在矮窗与横屏下偏离 `min(46vh, 78vw)`，是为满足「不重叠、不裁切」而做的收缩

## 桌面歌词浮窗

浮窗由原生 `LyricOverlayView`（`TYPE_APPLICATION_OVERLAY`）绘制，渲染层只负责推歌词与样式：

| 交互 | 行为                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 拖动 | 未锁定时按下后位移超过 4dp 即进入拖动，不再要求长按；位置随手指实时移动并夹在屏幕内，抬手写入 `splayer_lyric_overlay`                  |
| 单击 | 未锁定时显示控制条（加锁 / 排列方向 / 关闭），2.5 秒后自动隐藏；控制条只有加锁图标，浮窗自身不提供解锁入口                             |
| 双击 | 未锁定时加锁                                                                                                                           |
| 长按 | 未锁定时按住 500ms 触发一次震动并加锁：收起控制条并弹「已锁定，在 App 内解锁」胶囊；整个手势由长按接管，后续位移与抬手都不再拖动或弹条 |

窗口基线标志是 `FLAG_NOT_FOCUSABLE or FLAG_LAYOUT_IN_SCREEN`，锁定态再追加 `FLAG_NOT_TOUCHABLE`，由 `LyricOverlayView.syncTouchable()` 在窗口挂上之后通过 `updateViewLayout` 提交（`addView` 之前窗口还不存在，改标志没有意义）。加上该标志后整窗不可触摸，落在歌词上的点击、长按、滑动全部落到下层应用，这就是「锁定穿透」的实现方式。窗口带 `FLAG_LAYOUT_IN_SCREEN`，`x / y` 与 `MotionEvent.rawX / rawY` 同一坐标系，拖动夹紧才不会因为状态栏偏移而算错。

锁定态唯一的解锁入口是 App 内的「锁定窗口」开关（`system.desktopLyric.locked`）。`src/platform/android/desktop-lyric-sync.ts` 对 `settings.system.desktopLyric` 做了 deep watch，开关变化 120ms 内就会带着 `locked: false` 重新 `setStyle`，原生 `applyStyle()` 清掉标志后恢复拖动与单击，所以浮窗锁上之后不打开 App 就解不开——这是真穿透的必然代价。

「只拦截长按、短按穿透下层」在同一块像素上做不到：`FLAG_NOT_TOUCHABLE` 是整窗开关，要么整窗收不到事件、要么吃掉落进窗口的每一个触摸；`setTouchableRegion` 一类的区域控制在 SDK 里没有公开 API，把触摸重新注入下层应用还需要 `INJECT_EVENTS` 签名权限。因此锁定只能在「吃掉触摸」与「完全穿透」之间二选一，这里选穿透。
