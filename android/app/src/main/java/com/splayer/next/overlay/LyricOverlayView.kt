package com.splayer.next.overlay

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.max

/** 浮窗单行歌词，时间单位毫秒 */
data class OverlayLine(
    /** 起始时间 */
    val startTime: Long,
    /** 结束时间，未知为 0 */
    val endTime: Long,
    /** 歌词原文 */
    val text: String,
    /** 翻译文本，无翻译为空串 */
    val translation: String,
)

/**
 * 浮窗样式
 *
 * 字段与渲染层 `settings.system.desktopLyric` 一一对应，原生侧不做任何默认值推断，
 * 每次渲染层变更都整份下发，避免两侧状态不一致
 */
data class OverlayStyle(
    /** 字号，单位 sp */
    val fontSize: Float = 24f,
    /** 字重，600 及以上视为加粗 */
    val fontWeight: Int = 600,
    /** 已播放文字颜色 */
    val playedColor: String = "rgb(254, 121, 113)",
    /** 未播放文字颜色 */
    val unplayedColor: String = "rgb(255, 255, 255)",
    /** 描边颜色，全透明表示关闭描边 */
    val strokeColor: String = "rgba(0, 0, 0, 0.5)",
    /** 是否绘制文字背景遮罩 */
    val backgroundMask: Boolean = false,
    /** 遮罩颜色与透明度 */
    val backgroundMaskColor: String = "rgba(0, 0, 0, 0.3)",
    /** 是否同时显示下一行 */
    val doubleLine: Boolean = true,
    /** 是否显示翻译 */
    val showTranslation: Boolean = true,
    /** 对齐方式，取值 left / center / right */
    val align: String = "center",
    /** 整体不透明度 0-1 */
    val opacity: Float = 1f,
    /** 是否按行内进度逐字高亮 */
    val wordByWord: Boolean = true,
    /** 是否锁定（锁定后点击穿透） */
    val locked: Boolean = false,
    /** 控制条锁定按钮文案 */
    val labelLock: String = "锁",
    /** 控制条解锁按钮文案 */
    val labelUnlock: String = "解",
    /** 控制条关闭按钮文案 */
    val labelClose: String = "关",
)

/**
 * 桌面歌词浮窗
 *
 * 用 `TYPE_APPLICATION_OVERLAY` 把一小块文字贴在屏幕最上层，自身尺寸只包住歌词文字，
 * 因此除浮窗区域外不会拦截其它应用的点击
 */
class LyricOverlayView(
    private val appContext: Context,
    private val onLockToggled: (Boolean) -> Unit,
    private val onCloseTapped: () -> Unit,
) : FrameLayout(appContext) {
    companion object {
        /** 浮窗位置持久化文件 */
        private const val PREFS_NAME = "splayer_lyric_overlay"

        /** 刷新节拍，250ms 即 4Hz，足够跟随普通歌词 */
        private const val TICK_INTERVAL_MS = 250L

        /** 控制条自动隐藏时长 */
        private const val CONTROLS_VISIBLE_MS = 2500L

        /** 判定开始拖动的最小位移（dp），避免手抖误判 */
        private const val DRAG_SLOP_DP = 4f

        /** 双击判定窗口 */
        private const val DOUBLE_TAP_MS = 300L

        /** 暂停时整体压暗的比例，用于提示当前不是播放状态 */
        private const val PAUSE_DIM = 0.72f

        /** 无歌曲时显示的占位文案 */
        private const val DEFAULT_TITLE = "SPlayer Next"
    }

    private val windowManager = appContext.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val handler = Handler(Looper.getMainLooper())

    private val content = LinearLayout(appContext)
    private val tvCurrent = TextView(appContext)
    private val tvTranslation = TextView(appContext)
    private val tvNext = TextView(appContext)
    private val controls = LinearLayout(appContext)
    private val tvLock = TextView(appContext)
    private val tvClose = TextView(appContext)

    private var style = OverlayStyle()
    private var lines: List<OverlayLine> = emptyList()
    private var title = ""
    private var artist = ""
    private var windowParams: WindowManager.LayoutParams? = null
    private var attached = false
    private var activeIndex = Int.MIN_VALUE
    private var anchorPosition = 0L
    private var anchorElapsed = SystemClock.elapsedRealtime()
    private var playing = false
    private var speed = 1f
    private var dragging = false

    private var controlsVisible = false
    private var downRawX = 0f
    private var downRawY = 0f
    private var startX = 0
    private var startY = 0
    private var lastTapAt = 0L

    private val ticker = object : Runnable {
        override fun run() {
            tick()
            handler.postDelayed(this, TICK_INTERVAL_MS)
        }
    }

    private val tapAction = Runnable {
        if (controls.visibility == View.VISIBLE) hideControls() else showControls()
    }

    /** 进入拖动状态，轻微放大提示已被抓起 */
    private fun startDrag() {
        dragging = true
        content.scaleX = 1.02f
        content.scaleY = 1.02f
        hideControls()
    }

    private val hideControlsAction = Runnable { hideControls() }

    init {
        buildContent()
        applyAppearance()
        renderPlaceholder()
    }

    /** 浮窗是否已挂在窗口上 */
    val isShowing: Boolean
        get() = attached

    /**
     * 显示浮窗
     * @returns 加入窗口成功时为 true，权限被回收或系统拒绝时为 false
     */
    fun show(): Boolean {
        if (attached) return true
        val params = buildWindowParams()
        val added = runCatching { windowManager.addView(this, params) }.isSuccess
        if (!added) return false
        windowParams = params
        attached = true
        applyLockFlags()
        activeIndex = Int.MIN_VALUE
        tick()
        startTicker()
        return true
    }

    /** 移除浮窗并停止计时，可重复调用 */
    fun hide() {
        if (!attached) {
            stopTicker()
            return
        }
        stopTicker()
        handler.removeCallbacksAndMessages(null)
        runCatching { windowManager.removeView(this) }
        attached = false
        windowParams = null
    }

    /**
     * 更新歌词内容
     * @param next - 按时间升序排列的歌词行
     * @param songTitle - 歌曲名，用于无歌词占位
     * @param songArtist - 艺术家，用于无歌词占位
     */
    fun updateLines(next: List<OverlayLine>, songTitle: String, songArtist: String) {
        lines = next
        title = songTitle
        artist = songArtist
        activeIndex = Int.MIN_VALUE
        if (attached) tick()
    }

    /**
     * 更新样式
     * @param next - 完整样式快照
     */
    fun applyStyle(next: OverlayStyle) {
        val lockChanged = next.locked != style.locked
        style = next
        applyAppearance()
        if (attached && lockChanged) applyLockFlags()
        if (!attached) return
        activeIndex = Int.MIN_VALUE
        tick()
    }

    /**
     * 重新锚定播放进度
     *
     * 渲染层只负责低频重锚，中间的位置由本视图按 `SystemClock.elapsedRealtime()` 插值，
     * 这样即使 WebView 退到后台被系统限流，歌词仍然能继续推进
     * @param position - 锚点位置，毫秒
     * @param playing - 锚点时是否正在播放
     * @param speed - 播放速度倍率
     */
    fun updatePlayback(position: Long, playing: Boolean, speed: Float) {
        anchorPosition = position
        anchorElapsed = SystemClock.elapsedRealtime()
        this.playing = playing
        this.speed = if (speed > 0f) speed else 1f
        applyAlpha()
        if (!attached) return
        tick()
        if (playing) startTicker() else stopTicker()
    }

    /**
     * 释放资源，Activity 销毁时调用
     */
    fun release() {
        hide()
    }

    override fun onDetachedFromWindow() {
        stopTicker()
        super.onDetachedFromWindow()
    }

    /** 构建浮窗内容视图 */
    private fun buildContent() {
        content.orientation = LinearLayout.VERTICAL

        tvCurrent.maxWidth = maxWidthPx()
        tvCurrent.includeFontPadding = false
        tvCurrent.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        )

        tvTranslation.maxWidth = maxWidthPx()
        tvTranslation.includeFontPadding = false
        tvTranslation.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(2f).toInt() }

        tvNext.maxWidth = maxWidthPx()
        tvNext.includeFontPadding = false
        tvNext.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(2f).toInt() }

        content.addView(tvCurrent)
        content.addView(tvTranslation)
        content.addView(tvNext)

        buildControls()
        val contentParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
        contentParams.gravity = Gravity.CENTER_HORIZONTAL
        contentParams.bottomMargin = dp(6f).toInt()
        content.layoutParams = contentParams

        val controlsParams = LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
        controlsParams.gravity = Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM
        controls.layoutParams = controlsParams

        addView(content)
        addView(controls)
    }

    /** 构建单击后浮现的锁定与关闭控制条 */
    private fun buildControls() {
        controls.orientation = LinearLayout.HORIZONTAL
        controls.visibility = View.GONE
        controls.gravity = Gravity.CENTER
        controls.setPadding(dp(5f).toInt(), dp(5f).toInt(), dp(5f).toInt(), dp(5f).toInt())
        controls.background = roundedBackground(Color.argb(132, 0, 0, 0), 20f)
        controls.elevation = dp(6f)

        listOf(tvLock to { toggleLock() }, tvClose to { onCloseTapped() }).forEach { (button, action) ->
            button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            button.setTextColor(Color.argb(240, 255, 255, 255))
            button.includeFontPadding = false
            button.gravity = Gravity.CENTER
            button.setPadding(dp(14f).toInt(), dp(7f).toInt(), dp(14f).toInt(), dp(7f).toInt())
            button.background = roundedBackground(Color.argb(38, 255, 255, 255), 15f)
            button.setOnClickListener { action() }
            val params = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            params.marginStart = dp(4f).toInt()
            params.marginEnd = dp(4f).toInt()
            button.layoutParams = params
            controls.addView(button)
        }
    }

    /** 把样式应用到视图上 */
    private fun applyAppearance() {
        tvCurrent.setTextSize(TypedValue.COMPLEX_UNIT_SP, style.fontSize)
        tvCurrent.typeface = Typeface.create(
            Typeface.DEFAULT,
            if (style.fontWeight >= 600) Typeface.BOLD else Typeface.NORMAL,
        )
        tvTranslation.setTextSize(TypedValue.COMPLEX_UNIT_SP, style.fontSize * 0.62f)
        tvTranslation.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
        tvNext.setTextSize(TypedValue.COMPLEX_UNIT_SP, style.fontSize * 0.74f)
        tvNext.typeface = Typeface.create(
            Typeface.DEFAULT,
            if (style.fontWeight >= 600) Typeface.BOLD else Typeface.NORMAL,
        )

        val stroke = parseColor(style.strokeColor, Color.TRANSPARENT)
        if (Color.alpha(stroke) == 0) {
            tvCurrent.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT)
            tvNext.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT)
        } else {
            val radius = dp(1.6f)
            tvCurrent.setShadowLayer(radius, 0f, dp(0.6f), stroke)
            tvNext.setShadowLayer(radius, 0f, dp(0.6f), stroke)
        }

        tvTranslation.setTextColor(parseColor(style.unplayedColor, Color.WHITE))
        tvNext.setTextColor(parseColor(style.unplayedColor, Color.WHITE))
        tvCurrent.setTextColor(parseColor(style.unplayedColor, Color.WHITE))

        tvTranslation.visibility = View.GONE
        tvNext.visibility = View.GONE

        val maskColor = parseColor(style.backgroundMaskColor, Color.argb(76, 0, 0, 0))
        if (style.backgroundMask) {
            content.setPadding(dp(10f).toInt(), dp(4f).toInt(), dp(10f).toInt(), dp(4f).toInt())
            content.background = roundedBackground(maskColor, 10f)
        } else {
            content.setPadding(0, 0, 0, 0)
            content.background = null
        }

        (content.layoutParams as? LayoutParams)?.gravity = when (style.align) {
            "left" -> Gravity.START
            "right" -> Gravity.END
            else -> Gravity.CENTER_HORIZONTAL
        }
        tvLock.text = if (style.locked) style.labelUnlock else style.labelLock
        tvClose.text = style.labelClose

        applyAlpha()
    }

    /** 同步整体不透明度，暂停时额外压暗以提示状态 */
    private fun applyAlpha() {
        alpha = (style.opacity.coerceIn(0.15f, 1f)) * (if (playing) 1f else PAUSE_DIM)
    }

    /** 构建窗口参数，位置取自上次拖动结果 */
    private fun buildWindowParams(): WindowManager.LayoutParams {
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            val screen = appContext.resources.displayMetrics
            x = prefs.getInt("x", 0).coerceIn(-screen.widthPixels, screen.widthPixels)
            y = prefs.getInt("y", screen.heightPixels * 2 / 3)
                .coerceIn(0, screen.heightPixels - height.coerceAtLeast(0))
        }
    }

    /** 锁定后只禁用拖动与控制条，窗口仍需接收触摸以便双击解锁 */
    private fun applyLockFlags() {
        val params = windowParams ?: return
        params.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        runCatching { windowManager.updateViewLayout(this, params) }
    }

    private fun startTicker() {
        handler.removeCallbacks(ticker)
        handler.post(ticker)
    }

    private fun stopTicker() {
        handler.removeCallbacks(ticker)
    }

    /** 单次刷新，行号变化时整行重绘，其余情况只推进行内进度 */
    private fun tick() {
        val position = currentPosition()
        val index = pickIndex(position)
        if (index != activeIndex) {
            activeIndex = index
            renderAt(index, position)
            return
        }
        if (index >= 0 && playing && style.wordByWord) {
            val line = lines.getOrNull(index) ?: return
            tvCurrent.text = buildProgressText(line.text, progressOf(line, position))
        }
    }

    /**
     * 找出当前位置对应的歌词行，取最后一条已开始的行，避免间奏时来回跳
     * @param position - 当前播放位置，毫秒
     * @returns 行下标，尚未开始为 -1
     */
    private fun pickIndex(position: Long): Int {
        var index = -1
        for (i in lines.indices) {
            if (lines[i].startTime <= position) index = i
        }
        return index
    }

    /** 按锚点与播放速度插值出当前位置 */
    private fun currentPosition(): Long {
        if (!playing) return anchorPosition
        val delta = ((SystemClock.elapsedRealtime() - anchorElapsed) * speed).toLong()
        return anchorPosition + delta
    }

    /**
     * 计算行内已播放比例
     * @param line - 当前行
     * @param position - 当前播放位置，毫秒
     * @returns 0-1 之间的比例，时长未知时返回 0
     */
    private fun progressOf(line: OverlayLine, position: Long): Float {
        val span = line.endTime - line.startTime
        if (span <= 0L) return 0f
        return ((position - line.startTime).toFloat() / span).coerceIn(0f, 1f)
    }

    /**
     * 生成带已播放颜色片段的歌词文本
     *
     * 按字符数比例近似染色，不逐字测量宽度，代价是可以接受的对齐误差
     * @param text - 歌词原文
     * @param ratio - 已播放比例 0-1
     * @returns 可直接赋给 TextView 的富文本
     */
    private fun buildProgressText(text: String, ratio: Float): SpannableString {
        val spanned = SpannableString(text)
        val played = parseColor(style.playedColor, Color.WHITE)
        val unplayed = parseColor(style.unplayedColor, Color.WHITE)
        if (!style.wordByWord) {
            spanned.setSpan(ForegroundColorSpan(played), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            return spanned
        }
        val cut = (text.length * ratio).toInt().coerceIn(0, text.length)
        if (cut > 0) {
            spanned.setSpan(ForegroundColorSpan(played), 0, cut, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        if (cut < text.length) {
            spanned.setSpan(
                ForegroundColorSpan(unplayed),
                cut,
                text.length,
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
        }
        return spanned
    }

    /**
     * 渲染指定行及其下一行
     * @param index - 行下标，-1 表示尚未进入第一行
     * @param position - 当前播放位置，毫秒
     */
    private fun renderAt(index: Int, position: Long) {
        val line = lines.getOrNull(index)
        if (line == null) {
            renderPlaceholder()
            return
        }
        tvCurrent.text = buildProgressText(line.text, progressOf(line, position))
        val translated = line.translation
        if (style.showTranslation && translated.isNotEmpty()) {
            tvTranslation.text = translated
            tvTranslation.visibility = View.VISIBLE
        } else {
            tvTranslation.text = ""
            tvTranslation.visibility = View.GONE
        }

        // 浮窗只显示当前行与翻译，下一行不再渲染
        tvNext.text = ""
        tvNext.visibility = View.GONE
    }

    /** 无歌词或尚未开始时显示歌曲信息占位 */
    private fun renderPlaceholder() {
        tvCurrent.text = title.ifBlank { DEFAULT_TITLE }
        tvCurrent.setTextColor(parseColor(style.unplayedColor, Color.WHITE))
        tvTranslation.text = ""
        tvTranslation.visibility = View.GONE
        tvNext.text = artist
        tvNext.visibility = if (artist.isNotEmpty()) View.VISIBLE else View.GONE
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val params = windowParams ?: return false
        if (style.locked) {
            if (event.actionMasked == MotionEvent.ACTION_UP) handleLockedTap()
            return true
        }
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downRawX = event.rawX
                downRawY = event.rawY
                startX = params.x
                startY = params.y
                dragging = false
            }

            MotionEvent.ACTION_MOVE -> {
                val dx = event.rawX - downRawX
                val dy = event.rawY - downRawY
                if (!dragging && abs(dx) + abs(dy) > dp(DRAG_SLOP_DP)) startDrag()
                if (dragging) moveBy(dx, dy)
            }

            MotionEvent.ACTION_UP -> {
                if (dragging) finishDrag() else handleTap()
            }

            MotionEvent.ACTION_CANCEL -> {
                if (dragging) finishDrag() else handler.removeCallbacks(tapAction)
            }
        }
        return true
    }

    /**
     * 按位移移动窗口，并限制在屏幕范围内
     * @param dx - 相对按下点的横向位移
     * @param dy - 相对按下点的纵向位移
     */
    private fun moveBy(dx: Float, dy: Float) {
        val params = windowParams ?: return
        val screen = appContext.resources.displayMetrics
        val maxX = max(0, (screen.widthPixels - width) / 2)
        val maxY = max(0, screen.heightPixels - height)
        params.x = (startX + dx).toInt().coerceIn(-maxX, maxX)
        params.y = (startY + dy).toInt().coerceIn(0, maxY)
        runCatching { windowManager.updateViewLayout(this, params) }
    }

    /** 结束拖动并持久化位置 */
    private fun finishDrag() {
        dragging = false
        content.scaleX = 1f
        content.scaleY = 1f
        val params = windowParams ?: return
        prefs.edit().putInt("x", params.x).putInt("y", params.y).apply()
    }

    /** 单击显示控制条，双击切换锁定 */
    private fun handleTap() {
        val now = SystemClock.elapsedRealtime()
        if (now - lastTapAt <= DOUBLE_TAP_MS) {
            handler.removeCallbacks(tapAction)
            lastTapAt = 0L
            toggleLock()
            return
        }
        lastTapAt = now
        handler.postDelayed(tapAction, DOUBLE_TAP_MS)
    }

    /** 锁定状态下只认双击解锁，单击不响应 */
    private fun handleLockedTap() {
        val now = SystemClock.elapsedRealtime()
        if (now - lastTapAt <= DOUBLE_TAP_MS) {
            lastTapAt = 0L
            toggleLock()
            return
        }
        lastTapAt = now
    }

    /** 切换锁定状态并同步回渲染层 */
    private fun toggleLock() {
        style = style.copy(locked = !style.locked)
        applyLockFlags()
        hideControls()
        onLockToggled(style.locked)
    }

    private fun showControls() {
        tvLock.text = if (style.locked) style.labelUnlock else style.labelLock
        controlsVisible = true
        controls.visibility = View.VISIBLE
        renderAt(activeIndex, currentPosition())
        handler.removeCallbacks(hideControlsAction)
        handler.postDelayed(hideControlsAction, CONTROLS_VISIBLE_MS)
    }

    private fun hideControls() {
        handler.removeCallbacks(hideControlsAction)
        controlsVisible = false
        controls.visibility = View.GONE
        renderAt(activeIndex, currentPosition())
    }

    /**
     * dp 转像素
     * @param value - dp 值
     * @returns 像素值
     */
    private fun dp(value: Float): Float = value * appContext.resources.displayMetrics.density

    /** 浮窗最大宽度，留出屏幕两侧边距 */
    private fun maxWidthPx(): Int = (appContext.resources.displayMetrics.widthPixels * 0.92f).toInt()

    /**
     * 生成圆角背景
     * @param color - 填充颜色
     * @param radiusDp - 圆角半径（dp）
     * @returns 圆角矩形 drawable
     */
    private fun roundedBackground(color: Int, radiusDp: Float): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(radiusDp)
            setColor(color)
        }

    /**
     * 解析 `#RRGGBB` 与 `rgb()/rgba()` 两种颜色写法
     * @param value - 颜色字符串
     * @param fallback - 解析失败时的兜底颜色
     * @returns ARGB 颜色值
     */
    private fun parseColor(value: String, fallback: Int): Int {
        val text = value.trim()
        if (text.isEmpty()) return fallback
        if (text.startsWith("#")) {
            return runCatching { Color.parseColor(text) }.getOrDefault(fallback)
        }
        val match = COLOR_PATTERN.find(text) ?: return fallback
        val red = match.groupValues[1].toIntOrNull() ?: return fallback
        val green = match.groupValues[2].toIntOrNull() ?: return fallback
        val blue = match.groupValues[3].toIntOrNull() ?: return fallback
        val alphaText = match.groupValues[4]
        val alpha = if (alphaText.isEmpty()) 1f else alphaText.toFloatOrNull() ?: 1f
        return Color.argb(
            (alpha.coerceIn(0f, 1f) * 255).toInt(),
            red.coerceIn(0, 255),
            green.coerceIn(0, 255),
            blue.coerceIn(0, 255),
        )
    }
}

/** `rgb()` 与 `rgba()` 颜色写法 */
private val COLOR_PATTERN = Regex(
    "^rgba?\\(\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*(?:,\\s*([\\d.]+)\\s*)?\\)$",
)
