package com.splayer.next.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Path
import android.os.SystemClock
import android.text.Layout
import android.util.Log
import android.view.animation.DecelerateInterpolator
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.max

/**
 * 按像素推进的高亮文本
 *
 * 用「未播放色画一遍整段 + 裁剪到已播放区域再用已播放色画一遍」代替沿用整字的
 * `ForegroundColorSpan` 切换，高亮边缘可以停在两个字之间任意像素上，逐字歌词因此是连续推进
 * 而不是一个字一个字地跳。排版交给 `TextView`；横排装不下时整段按跑马灯平移，其余情况按进度滚动
 * @param context - 上下文
 */
internal class ProgressTextView(context: Context) : TextView(context) {
    private companion object {
        /** 播放边缘走到视口这个比例就开始滚动，让下一段在贴到边界之前先露出来 */
        private const val SCROLL_TRIGGER_RATIO = 0.62f

        /** 滚动位移动画时长，跨多拍缓动完成，短了会追不上换行、长了像硬跳 */
        private const val SCROLL_ANIM_MS = 280L

        /** 滚动距离小于该像素值时直接贴合目标，避免连续小幅推进打断动画 */
        private const val SCROLL_SNAP_PX = 16f

        /** 截断处的省略号，只在被钳制且不滚动的横排里出现 */
        private const val ELLIPSIS = "…"

        /** 跑马灯速度，单位 dp/s：慢到看得清，又不至于一句唱完还没走到行尾 */
        private const val MARQUEE_SPEED_DP_PER_SEC = 56f

        /** 跑马灯停在行首的时长，留出看清开头的时间 */
        private const val MARQUEE_START_HOLD_MS = 700L

        /** 跑马灯停在行尾的时长，末尾几个字要能完整看住 */
        private const val MARQUEE_END_HOLD_MS = 700L

        /** 偏移变化不到该像素值就不重绘，行首行尾的停顿期间不空转 */
        private const val MARQUEE_REDRAW_PX = 0.5f
    }

    /** 已播放区域的颜色 */
    var playedColor: Int = Color.WHITE
        set(value) {
            field = value
            invalidate()
        }

    /** 未播放区域的颜色 */
    var unplayedColor: Int = Color.WHITE
        set(value) {
            field = value
            invalidate()
        }

    /** 是否竖排，竖排时进度沿 y 轴推进，横排沿 x 轴推进 */
    var vertical: Boolean = false

    /** 实际触发绘制的次数，供逐字推进的性能统计读取 */
    var renderCount: Int = 0
        private set

    /** 清零绘制计数，窗口重新显示时调用，避免把上一条歌词的数据算进来 */
    fun resetRenderCount() {
        renderCount = 0
    }

    /** 当前进度，0-1 */
    private var ratio: Float = 0f

    /** 已播放像素长度，用于过滤不足 1px 的推进 */
    private var playedPx: Int = 0

    /** 缓存的总长度：横排为各行宽度之和，竖排为排版高度 */
    private var totalLength: Float = 0f

    /** 是否允许内部滚动，只有设置了横排宽度上限或竖排高度上限时才打开 */
    var scrollEnabled: Boolean = false

    /** 截断处是否不画省略号，切句叠层整行淡出时按整字收边即可，补省略号反而突兀 */
    var hideEllipsis: Boolean = false

    /** 当前滚动偏移，横排是 x、竖排是 y，单位 px */
    private var scrollOffset = 0f

    /** 滚动目标值，只在推进到视口边缘时增大，避免来回抖 */
    private var scrollTarget = 0f

    /** 复用的滚动动画，换句或跨过视口才重启，逐帧推进里不会新建 */
    private val scrollAnimator = ValueAnimator.ofFloat(0f, 0f).apply {
        duration = SCROLL_ANIM_MS
        interpolator = DecelerateInterpolator()
    }

    /** 滚动动画的起始时刻，动画结束时用来算这一段的时长 */
    private var scrollStartedAt = 0L

    /** 当前滚动偏移，供几何日志读取 */
    val scrollAmount: Float
        get() = scrollOffset

    /** 是否走横向跑马灯，横排单行时打开，文本放得下就完全不动 */
    var marqueeEnabled: Boolean = false

    /** 当前行已经唱过的时长，跑马灯的相位只由它推算，丢帧或暂停后恢复都不会跑偏 */
    var marqueeElapsed: Long = 0L
        private set

    /** 最近一次绘制用的滚动偏移，跑马灯与进度滚动共用，供几何日志读取 */
    var drawnOffset: Float = 0f
        private set

    /** 当前进度，供切句过渡把旧主行的画面复制到叠层 */
    val playedRatio: Float
        get() = ratio

    /**
     * 直接落位滚动偏移，供切句过渡把旧主行的滚动位置复制到叠层
     * @param amount - 目标偏移，单位 px，负数按 0 处理
     */
    fun snapScrollTo(amount: Float) {
        scrollAnimator.cancel()
        val clamped = amount.coerceAtLeast(0f)
        scrollOffset = clamped
        scrollTarget = clamped
        invalidate()
    }

    init {
        scrollAnimator.addUpdateListener { animation ->
            scrollOffset = animation.animatedValue as Float
            invalidate()
        }
        scrollAnimator.addListener(object : AnimatorListenerAdapter() {
            override fun onAnimationStart(animation: Animator) {
                scrollStartedAt = SystemClock.elapsedRealtime()
            }

            override fun onAnimationEnd(animation: Animator) {
                Log.d("LyricOverlay", "autoscroll end offset=${scrollOffset.toInt()} ms=${SystemClock.elapsedRealtime() - scrollStartedAt}")
            }
        })
    }

    /** 换行或尺寸变化后把滚动与跑马灯一起归零，新的一句从行首开始显示 */
    fun resetScroll() {
        scrollAnimator.cancel()
        scrollOffset = 0f
        scrollTarget = 0f
        marqueeElapsed = 0L
        drawnOffset = 0f
        invalidate()
    }

    /**
     * 让正在唱的位置提前留在视口内
     *
     * 触发点从"贴到视口边缘"前移到视口 62%，演唱推进到该位置就开始滚动，下一段在进入
     * 边界之前先露出来；动画没走完时再次推进从当前偏移续接，只抬高目标值，不回退
     * @param edge - 已播放像素长度，横排为 x 方向、竖排为 y 方向
     */
    private fun followPlayedEdge(edge: Int) {
        if (!scrollEnabled) return
        val viewport = if (vertical) height.toFloat() else width.toFloat()
        if (viewport <= 0f || totalLength <= viewport) return
        val trigger = viewport * SCROLL_TRIGGER_RATIO
        if (edge <= trigger) return
        val next = snapToGlyph((edge - trigger).coerceAtMost(totalLength - viewport), layout ?: return)
        if (next <= scrollTarget) return
        val from = scrollOffset.toInt()
        scrollTarget = next.coerceAtLeast(0f)
        // 距目标只差几个像素时直接贴上去，目标频繁小幅推进时不会反复重启动画
        if (scrollTarget - scrollOffset < SCROLL_SNAP_PX) {
            scrollOffset = scrollTarget
            invalidate()
            Log.d("LyricOverlay", "autoscroll snap from=$from to=${scrollTarget.toInt()}")
            return
        }
        scrollAnimator.cancel()
        scrollAnimator.setFloatValues(scrollOffset, scrollTarget)
        scrollAnimator.start()
        Log.d("LyricOverlay", "autoscroll from=$from to=${scrollTarget.toInt()} trigger=threshold")
    }

    /**
     * 推进跑马灯
     *
     * 偏移只由行内已播放的时长推算，暂停、丢帧、拖动进度条之后都不会停在错误的位置；
     * 预测出来的偏移没跨过半个像素就不重绘，行首与行尾的停顿期间一帧都不会多画
     * @param elapsed - 当前行已播放的时长，毫秒
     */
    fun setMarqueeElapsed(elapsed: Long) {
        if (!marqueeEnabled || elapsed == marqueeElapsed) return
        marqueeElapsed = elapsed
        val layout = layout ?: return
        val distance = marqueeDistanceOf(layout)
        if (distance <= 0f) return
        if (abs(marqueeOffsetAt(elapsed, distance) - drawnOffset) < MARQUEE_REDRAW_PX) return
        postInvalidateOnAnimation()
    }

    /**
     * 跑马灯需要滚多远
     *
     * 视口装不下才滚；距离取超宽部分并向上对齐到整字边界，停在行尾时左侧正好从一个整字开始、
     * 右侧留一点空白，两端都不会切出半个字
     * @param layout - 当前排版
     * @returns 滚动距离，px，文本放得下时为 0
     */
    private fun marqueeDistanceOf(layout: Layout): Float {
        val usable = (width - compoundPaddingLeft - compoundPaddingRight).toFloat()
        if (usable <= 0f) return 0f
        val overflow = layout.getLineWidth(0) - usable
        if (overflow <= 0f) return 0f
        return snapToGlyph(overflow, layout)
    }

    /**
     * 跑马灯的偏移
     *
     * 行首停顿 → 滚到行尾 → 行尾停顿 → 滚回行首，一环接一环；单程时长由距离与速度决定，
     * 于是同一句歌词的偏移只跟已经唱过的时长有关，回算不累积误差
     * @param elapsed - 当前行已播放的时长，毫秒
     * @param distance - 需要滚动的距离，px
     * @returns 横向偏移，px
     */
    private fun marqueeOffsetAt(elapsed: Long, distance: Float): Float {
        if (elapsed <= 0L || distance <= 0f) return 0f
        val speedPx = MARQUEE_SPEED_DP_PER_SEC * resources.displayMetrics.density
        val legMs = max(1L, (distance / speedPx * 1000f).toLong())
        val backwardStart = MARQUEE_START_HOLD_MS + legMs + MARQUEE_END_HOLD_MS
        val period = backwardStart + legMs
        val t = elapsed % period
        return when {
            t < MARQUEE_START_HOLD_MS -> 0f
            t < MARQUEE_START_HOLD_MS + legMs -> distance * ((t - MARQUEE_START_HOLD_MS).toFloat() / legMs)
            t < backwardStart -> distance
            else -> distance * (1f - (t - backwardStart).toFloat() / legMs)
        }
    }

    /**
     * 把滚动偏移对齐到整字边界
     *
     * 视口首字只允许整字进出：偏移向上取整到下一个字形起点，动画中间的每一帧也要走这里，
     * 因此任何一帧都不会在边界上留下 1-3px 的残边；横排按字符宽度累加，竖排按整行高度累加
     * @param offset - 期望的滚动偏移，px
     * @param layout - 当前排版
     * @returns 不小于 `offset` 的最小字形边界
     */
    private fun snapToGlyph(offset: Float, layout: Layout): Float {
        if (offset <= 0f) return 0f
        val bounds = glyphBounds(layout)
        for (bound in bounds) if (bound >= offset) return bound
        return bounds[bounds.size - 1]
    }

    /**
     * 整字边界表，同一份排版只算一次
     *
     * 逐帧滚动时每帧都要对齐，逐字 measureText 是 JNI 调用，缓存后一帧只做一次比较
     * @param layout - 当前排版
     * @returns 从小到大的字形边界，第一个为 0、最后一个为总长
     */
    private fun glyphBounds(layout: Layout): FloatArray {
        if (glyphBoundsLayout === layout) return glyphBoundsCache
        val count = if (vertical) {
            layout.lineCount
        } else {
            layout.getLineEnd(0) - layout.getLineStart(0)
        }
        val bounds = FloatArray(count + 1)
        if (vertical) {
            var acc = 0f
            for (line in 0 until count) {
                acc += (layout.getLineBottom(line) - layout.getLineTop(line)).toFloat()
                bounds[line + 1] = acc
            }
        } else {
            val start = layout.getLineStart(0)
            var acc = 0f
            for (i in 0 until count) {
                acc += paint.measureText(layout.text, start + i, start + i + 1)
                bounds[i + 1] = acc
            }
        }
        glyphBoundsLayout = layout
        glyphBoundsCache = bounds
        return bounds
    }

    /** 复用裁剪路径，绘制过程中不分配新对象 */
    private val clipPath = Path()

    /** 整字边界表及其对应的排版，排版换了就重算 */
    private var glyphBoundsLayout: Layout? = null
    private var glyphBoundsCache = FloatArray(0)

    /** 截断用的裁剪路径，同样复用 */
    private val textClip = Path()

    /** 上一次截断日志的键，避免每帧重复打同一行 */
    private var lastEllipsizeKey = ""

    /** 上一次裁切日志的键，只在裁切点变化时打印 */
    private var lastClipKey = ""

    /**
     * 设置播放进度
     * @param value - 0 到 1 的比例，超出范围会被截断
     */
    fun setPlayedRatio(value: Float) {
        ratio = value.coerceIn(0f, 1f)
        if (totalLength <= 0f) {
            // 还没排版，像素长度算不出来，等 onDraw 里按新长度补算
            playedPx = -1
            renderCount++
            postInvalidateOnAnimation()
            return
        }
        val px = (ratio * totalLength).toInt()
        if (px == playedPx) return
        playedPx = px
        renderCount++
        // 只在像素级变化时排队重绘，60fps 的帧回调里绝大多数调用到这里就返回
        postInvalidateOnAnimation()
        followPlayedEdge(px)
    }

    /** 文本或排版变化后，之前缓存的长度与像素进度都失效 */
    override fun onTextChanged(text: CharSequence?, start: Int, lengthBefore: Int, lengthAfter: Int) {
        super.onTextChanged(text, start, lengthBefore, lengthAfter)
        totalLength = 0f
        playedPx = -1
    }

    override fun onDraw(canvas: Canvas) {
        val layout = layout
        if (layout == null) {
            super.onDraw(canvas)
            return
        }
        refreshTotalLength(layout)
        if (playedPx < 0) playedPx = (ratio * totalLength).toInt()
        val target = playedPx.coerceIn(0, totalLength.toInt())

        val paint = paint
        val previousColor = paint.color
        // 和 TextView 自身一样把排版坐标平移到内容区左上角，padding 与 gravity 的偏移才不会让裁剪错位；
        // 横排装不下时走跑马灯、竖排超长时走进度滚动，两者互斥，共用同一份平移量；
        // 平移量只在停顿时取整字边界，滚动途中按像素平移，否则动画会被量化成一格一格
        val distance = if (marqueeEnabled) marqueeDistanceOf(layout) else 0f
        val marquee = marqueeOffsetAt(marqueeElapsed, distance)
        val settled = marquee <= 0f || marquee >= distance
        val offset = if (distance > 0f) {
            if (settled) snapToGlyph(marquee, layout) else marquee
        } else if (scrollEnabled) {
            snapToGlyph(scrollOffset, layout)
        } else {
            0f
        }
        drawnOffset = offset
        val moving = distance > 0f && !settled
        val cut = if (moving) null else truncateCut(layout, offset)
        canvas.save()
        canvas.translate(
            compoundPaddingLeft.toFloat() - if (vertical) 0f else offset,
            extendedPaddingTop.toFloat() - if (vertical) offset else 0f,
        )
        if (moving) {
            // 滚动途中两端允许半个字滚出视口，按视口矩形裁切；停顿时才按字形边界收边
            val usable = (width - compoundPaddingLeft - compoundPaddingRight).toFloat()
            canvas.clipRect(offset, 0f, offset + usable, layout.height.toFloat())
        } else if (cut != null) {
            // 内容被视口切掉时按字形边界裁剪，半个字不留在边界上
            canvas.clipPath(truncateClip(layout, cut))
        }
        paint.color = unplayedColor
        layout.draw(canvas)
        if (target > 0) {
            canvas.save()
            canvas.clipPath(playedClip(layout, target.toFloat()))
            paint.color = playedColor
            layout.draw(canvas)
            canvas.restore()
        }
        canvas.restore()
        if (cut != null && cut.ellipsis) {
            paint.color = if (target >= cut.cutX) playedColor else unplayedColor
            canvas.drawText(
                ELLIPSIS,
                compoundPaddingLeft + cut.cutX,
                extendedPaddingTop + cut.baseline,
                paint,
            )
        }
        paint.color = previousColor
    }

    /**
     * 按字形边界求截断位置
     *
     * 内容超出视口时（宽度钳制未滚动、滚动到中段、竖排高度钳制）逐字累加
     * `measureText`/行高，停在最后一个完整字上，半个字不留在边界外侧；横排非滚动且不走跑马灯时
     * 再在截断处补一个省略号，滚动与跑马灯状态下不发省略号（整行平移，位置每帧都在变）
     * @param layout - 当前排版
     * @param offset - 本次绘制使用的滚动偏移，已对齐到整字边界
     * @returns 截断界限与是否需要省略号，未越界返回 null
     */
    private fun truncateCut(layout: Layout, offset: Float): TruncateCut? {
        if (vertical) {
            val usable = (height - compoundPaddingTop - compoundPaddingBottom).toFloat()
            if (usable <= 0f) return null
            val limit = offset + usable
            var acc = 0f
            var kept = 0
            for (line in 0 until layout.lineCount) {
                val lineHeight =
                    (layout.getLineBottom(line) - layout.getLineTop(line)).toFloat()
                if (acc + lineHeight > limit) break
                acc += lineHeight
                kept++
            }
            if (kept >= layout.lineCount) return null
            logClip(acc, limit)
            return TruncateCut(layout.width.toFloat(), acc, false, 0f)
        }
        val usable = (width - compoundPaddingLeft - compoundPaddingRight).toFloat()
        if (usable <= 0f) return null
        val limit = offset + usable
        val last = layout.lineCount - 1
        if (last < 0) return null
        val start = layout.getLineStart(last)
        val end = layout.getLineEnd(last)
        if (end - start <= 0) return null
        // 整行放得下就不要裁，否则给省略号预留的宽度会把最后一个字挤掉
        if (paint.measureText(layout.text, start, end) <= limit) return null
        // 滚动、跑马灯或叠层淡出时不发省略号，截断处直接收边；其余情况给它留出位置
        val ellipsis = !scrollEnabled && !hideEllipsis && !marqueeEnabled
        val ellipsisWidth = if (ellipsis) paint.measureText(ELLIPSIS) else 0f
        val text = layout.text
        var acc = 0f
        var kept = 0
        for (i in start until end) {
            val advance = paint.measureText(text, i, i + 1)
            if (acc + advance > limit - ellipsisWidth) break
            acc += advance
            kept++
        }
        if (kept >= end - start) return null
        if (ellipsis) {
            val key = "$kept/${end - start}/${limit.toInt()}"
            if (key != lastEllipsizeKey) {
                lastEllipsizeKey = key
                Log.d("LyricOverlay", "ellipsize keep=$kept total=${end - start} limit=${limit.toInt()}")
            }
        }
        logClip(acc, limit)
        val baseline = layout.getLineBaseline(last).toFloat()
        return TruncateCut(acc, layout.height.toFloat(), ellipsis, baseline)
    }

    /**
     * 打印裁切点，验收时要能对上"最右是完整字形"
     * @param cut - 裁切位置，横排是 x 像素、竖排是 y 像素
     * @param limit - 本次裁切对应的可视界限
     */
    private fun logClip(cut: Float, limit: Float) {
        val key = "${cut.toInt()}/${limit.toInt()}/$scrollEnabled/$vertical"
        if (key == lastClipKey) return
        lastClipKey = key
        val axis = if (vertical) "y" else "x"
        Log.d(
            "LyricOverlay",
            "clip $axis=${cut.toInt()} limit=${limit.toInt()} scroll=$scrollEnabled vertical=$vertical",
        )
    }

    /**
     * 截断用的裁剪路径
     * @param layout - 当前排版
     * @param cut - 截断界限，横排取 x、竖排取 y
     * @returns 复用的裁剪路径
     */
    private fun truncateClip(layout: Layout, cut: TruncateCut): Path {
        textClip.rewind()
        if (vertical) {
            textClip.addRect(0f, 0f, layout.width.toFloat(), cut.cutY, Path.Direction.CW)
            return textClip
        }
        val last = layout.lineCount - 1
        for (line in 0 until last) {
            textClip.addRect(
                0f,
                layout.getLineTop(line).toFloat(),
                layout.width.toFloat(),
                layout.getLineBottom(line).toFloat(),
                Path.Direction.CW,
            )
        }
        textClip.addRect(
            0f,
            layout.getLineTop(last).toFloat(),
            cut.cutX,
            layout.getLineBottom(last).toFloat(),
            Path.Direction.CW,
        )
        return textClip
    }

    /**
     * 截断结果
     * @param cutX - 横排裁剪到的 x 偏移，px
     * @param cutY - 竖排裁剪到的 y 偏移，px
     * @param ellipsis - 是否需要在截断处补省略号
     * @param baseline - 省略号基线，px
     */
    private class TruncateCut(
        val cutX: Float,
        val cutY: Float,
        val ellipsis: Boolean,
        val baseline: Float,
    )

    /**
     * 重算缓存的排版总长度
     * @param layout - 当前排版
     */
    private fun refreshTotalLength(layout: Layout) {
        val total = if (vertical) {
            layout.height.toFloat()
        } else {
            var sum = 0f
            for (line in 0 until layout.lineCount) sum += layout.getLineWidth(line)
            sum
        }
        if (total != totalLength) totalLength = total
    }

    /**
     * 已播放区域的裁剪路径
     *
     * 横排按行累加宽度，已走完的行整行裁满，正在推进的行裁到前缀宽度；竖排直接按 y 裁剪
     * @param layout - 当前排版
     * @param played - 已播放像素长度
     * @returns 复用的裁剪路径
     */
    private fun playedClip(layout: Layout, played: Float): Path {
        clipPath.rewind()
        if (vertical) {
            clipPath.addRect(0f, 0f, width.toFloat(), played, Path.Direction.CW)
            return clipPath
        }
        var consumed = 0f
        for (line in 0 until layout.lineCount) {
            val lineWidth = layout.getLineWidth(line)
            val take = (played - consumed).coerceIn(0f, lineWidth)
            if (take <= 0f) break
            val left = layout.getLineLeft(line)
            clipPath.addRect(
                left,
                layout.getLineTop(line).toFloat(),
                left + take,
                layout.getLineBottom(line).toFloat(),
                Path.Direction.CW,
            )
            if (take < lineWidth) break
            consumed += lineWidth
        }
        return clipPath
    }
}
