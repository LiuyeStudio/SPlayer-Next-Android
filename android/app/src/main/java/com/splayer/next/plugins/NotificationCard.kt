package com.splayer.next.plugins

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaNotification
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaStyleNotificationHelper
import com.google.common.collect.ImmutableList
import com.splayer.next.R
import java.io.File
import java.io.FileOutputStream
import java.util.Collections
import java.util.concurrent.Executors
import kotlin.math.max

/**
 * 通知栏卡片的背景位图绘制
 *
 * Media3 的默认通知只有一张方形封面，卡片底色由系统自行决定，无法满足「左侧模糊延展 + 右侧完整封面」的视觉。
 * 这里用纯 Kotlin 像素循环生成两部位图：方形封面（右）与模糊面板（左，带 alpha 渐隐），
 * 面板左上角完全透明，让主题底色从最左端透出，从而左右自然融合
 */
internal object NotificationCardPainter {
    /** 模糊前的降采样倍数，模糊图看不出细节，缩小后模糊代价可忽略 */
    private const val BLUR_DOWNSCALE = 6

    /** 盒式模糊的重复次数，两次以上才能把方块状过渡磨平 */
    private const val BLUR_PASSES = 3

    /** 盒式模糊半径，相对降采样后的小图 */
    private const val BLUR_RADIUS = 3

    /**
     * 居中裁切成正方形并加圆角
     *
     * 封面原始比例不一定是 1:1，按短边放大后居中裁切，保持不变形也不拉伸
     * @param cover - 原始封面位图
     * @param sizePx - 输出边长，单位像素
     * @param cornerRadiusPx - 圆角半径，单位像素
     * @returns 正方形封面位图
     */
    fun squareCover(cover: Bitmap, sizePx: Int, cornerRadiusPx: Float): Bitmap {
        val square = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(square)
        val scale = max(sizePx.toFloat() / cover.width, sizePx.toFloat() / cover.height)
        val scaledWidth = (cover.width * scale).toInt()
        val scaledHeight = (cover.height * scale).toInt()
        val left = (sizePx - scaledWidth) / 2
        val top = (sizePx - scaledHeight) / 2
        val rounded = Path().apply {
            addRoundRect(
                RectF(0f, 0f, sizePx.toFloat(), sizePx.toFloat()),
                cornerRadiusPx,
                cornerRadiusPx,
                Path.Direction.CW,
            )
        }
        canvas.save()
        canvas.clipPath(rounded)
        canvas.drawBitmap(
            cover,
            Rect(0, 0, cover.width, cover.height),
            Rect(left, top, left + scaledWidth, top + scaledHeight),
            Paint(Paint.FILTER_BITMAP_FLAG),
        )
        canvas.restore()
        return square
    }

    /**
     * 生成卡片左侧的模糊面板
     *
     * 面板取封面（按面板比例居中裁剪）模糊后的水平镜像，且镜像右端正好落在渐变结束处，
     * 因此紧贴封面左侧的那一列就是封面最左列的颜色；再用 DST_IN 线性渐变遮罩让最左端 alpha 归零，
     * 于是主题底色从最左端透出、到封面边缘色差为零
     * @param cover - 封面位图，用于取色
     * @param widthPx - 面板宽度，单位像素
     * @param heightPx - 面板高度，单位像素
     * @param fadeEndRatio - 渐变结束位置占宽度的比例，通常为封面左边缘
     * @returns 带 alpha 渐隐的模糊面板位图
     */
    fun blurredPanel(cover: Bitmap, widthPx: Int, heightPx: Int, fadeEndRatio: Float): Bitmap {
        val panel = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(panel)
        val fadeEndPx = (widthPx * fadeEndRatio).toInt().coerceIn(1, widthPx)
        val smallWidth = max(24, fadeEndPx / BLUR_DOWNSCALE)
        val smallHeight = max(24, heightPx / BLUR_DOWNSCALE)
        val small = Bitmap.createBitmap(smallWidth, smallHeight, Bitmap.Config.ARGB_8888)
        Canvas(small).drawBitmap(
            cover,
            cropRectFor(cover, fadeEndPx.toFloat() / heightPx),
            Rect(0, 0, smallWidth, smallHeight),
            Paint(Paint.FILTER_BITMAP_FLAG),
        )
        var pixels = IntArray(smallWidth * smallHeight)
        small.getPixels(pixels, 0, smallWidth, 0, 0, smallWidth, smallHeight)
        repeat(BLUR_PASSES) { pixels = blur(pixels, smallWidth, smallHeight, BLUR_RADIUS) }
        val blurred = Bitmap.createBitmap(pixels, smallWidth, smallHeight, Bitmap.Config.ARGB_8888)
        canvas.save()
        canvas.translate(fadeEndPx.toFloat(), 0f)
        canvas.scale(-1f, 1f)
        canvas.drawBitmap(
            blurred,
            null,
            Rect(0, 0, fadeEndPx, heightPx),
            Paint(Paint.FILTER_BITMAP_FLAG),
        )
        canvas.restore()
        val mask = LinearGradient(
            0f,
            0f,
            fadeEndPx.toFloat(),
            0f,
            intArrayOf(0x00FFFFFF, 0x2EFFFFFF, 0xA8FFFFFF.toInt(), 0xFFFFFFFF.toInt()),
            floatArrayOf(0f, 0.35f, 0.72f, 1f),
            Shader.TileMode.CLAMP,
        )
        val maskPaint = Paint().apply {
            shader = mask
            xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN)
        }
        canvas.drawRect(0f, 0f, widthPx.toFloat(), heightPx.toFloat(), maskPaint)
        return panel
    }

    /**
     * 按目标宽高比居中裁剪的源矩形
     * @param cover - 原始封面位图
     * @param targetAspect - 目标宽高比
     * @returns 可以直接用于 drawBitmap 的源矩形
     */
    private fun cropRectFor(cover: Bitmap, targetAspect: Float): Rect {
        val coverAspect = cover.width.toFloat() / cover.height
        if (coverAspect > targetAspect) {
            val keep = (cover.height * targetAspect).toInt().coerceAtLeast(1)
            val left = (cover.width - keep) / 2
            return Rect(left, 0, left + keep, cover.height)
        }
        val keep = (cover.width / targetAspect).toInt().coerceAtLeast(1)
        val top = (cover.height - keep) / 2
        return Rect(0, top, cover.width, top + keep)
    }

    /**
     * 一次横向 + 纵向的盒式模糊
     * @param source - 原始像素，ARGB_8888
     * @param width - 位图宽度
     * @param height - 位图高度
     * @param radius - 模糊半径，单位像素
     * @returns 模糊后的像素数组
     */
    private fun blur(source: IntArray, width: Int, height: Int, radius: Int): IntArray {
        val horizontal = IntArray(source.size)
        val vertical = IntArray(source.size)
        blurAxis(source, horizontal, width, height, radius, true)
        blurAxis(horizontal, vertical, width, height, radius, false)
        return vertical
    }

    /**
     * 沿单一方向做盒式模糊，边缘按最邻近像素延拓
     * @param source - 输入像素
     * @param target - 输出像素
     * @param width - 位图宽度
     * @param height - 位图高度
     * @param radius - 模糊半径
     * @param horizontal - true 为横向，false 为纵向
     */
    private fun blurAxis(
        source: IntArray,
        target: IntArray,
        width: Int,
        height: Int,
        radius: Int,
        horizontal: Boolean,
    ) {
        val window = radius * 2 + 1
        for (y in 0 until height) {
            for (x in 0 until width) {
                var alpha = 0
                var red = 0
                var green = 0
                var blue = 0
                for (offset in -radius..radius) {
                    val sx = if (horizontal) (x + offset).coerceIn(0, width - 1) else x
                    val sy = if (horizontal) y else (y + offset).coerceIn(0, height - 1)
                    val color = source[sy * width + sx]
                    alpha += (color ushr 24) and 0xFF
                    red += (color shr 16) and 0xFF
                    green += (color shr 8) and 0xFF
                    blue += color and 0xFF
                }
                target[y * width + x] =
                    ((alpha / window) shl 24) or
                        ((red / window) shl 16) or
                        ((green / window) shl 8) or
                        (blue / window)
            }
        }
    }
}

/**
 * 通知栏播放卡片
 *
 * 自带 MediaStyle（保证系统仍把它当媒体通知：锁屏、耳机按键、媒体会话路由都依赖这个会话令牌），
 * 同时用 RemoteViews 覆盖内容布局，才能画出左侧模糊、右侧完整封面的背景。
 * 封面在后台线程解码与模糊，就绪后再触发一次通知重绘
 * @param context - 应用上下文
 * @param lyricText - 读取当前歌词行的回调
 * @param lyricAsTitle - 是否把歌词行当标题
 * @param liked - 当前曲目是否已收藏
 * @param loadCover - 阻塞式封面解码，由会话的 BitmapLoader 提供，命中缓存时不会重复下载
 * @param onCoverReady - 封面生成完毕后的回调，用于触发通知重绘
 */
internal class SplayerMediaNotificationProvider(
    context: Context,
    private val lyricText: () -> String,
    private val lyricAsTitle: () -> Boolean,
    private val liked: () -> Boolean,
    private val loadCover: (Uri) -> Bitmap,
    private val onCoverReady: () -> Unit,
) : MediaNotification.Provider {
    /** 封面与面板的成套缓存，键与封面地址绑定，换歌后自然失效 */
    private class Artwork(val cover: Bitmap, val panel: Bitmap)

    private val appContext = context.applicationContext

    private val notificationManager =
        appContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private val mainHandler = Handler(Looper.getMainLooper())

    private val coverExecutor = Executors.newSingleThreadExecutor()

    /** 正在后台生成的封面地址，避免同一次重绘排队多份解码 */
    private val loadingKeys: MutableSet<String> = Collections.synchronizedSet(HashSet())

    @Volatile
    private var artworkKey: String? = null

    @Volatile
    private var artwork: Artwork? = null

    private val density = appContext.resources.displayMetrics.density

    /** debug 包才导出预览位图，正式包不产生任何文件 */
    private val debuggable =
        (appContext.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    /** 卡片高度，与布局里的固定高度保持一致 */
    private val cardHeightPx = dp(CARD_HEIGHT_DP)

    /** 封面显示边长，与布局里的封面尺寸保持一致 */
    private val coverSizePx = dp(COVER_SIZE_DP)

    /** 卡片宽度近似值，通知栏左右各留一点边距 */
    private val cardWidthPx =
        (appContext.resources.displayMetrics.widthPixels - dp(CARD_SIDE_MARGIN_DP)).coerceAtLeast(dp(240))

    private val coverCornerPx = dp(COVER_CORNER_DP)

    /** 面板位图按半分辨率绘制，模糊图不需要细节，省一半堆内存 */
    private val panelWidthPx = (cardWidthPx / 2).coerceAtLeast(1)

    /** 渐变结束位置占卡片宽度的比例，取封面左边缘，让模糊色在封面处刚好完全不透明 */
    private val fadeEndRatio =
        ((cardWidthPx - coverSizePx).toFloat() / cardWidthPx).coerceIn(0.3f, 0.92f)

    init {
        val channel = NotificationChannel(
            CHANNEL_ID,
            appContext.getString(R.string.notification_channel_playback),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = appContext.getString(R.string.notification_channel_playback)
            setShowBadge(false)
        }
        notificationManager.createNotificationChannel(channel)
    }

    /**
     * 通道信息，交给 Media3 在服务侧复用
     * @returns 通道 id 与名称
     */
    override fun getNotificationChannelInfo(): MediaNotification.Provider.NotificationChannelInfo =
        MediaNotification.Provider.NotificationChannelInfo(
            CHANNEL_ID,
            appContext.getString(R.string.notification_channel_playback),
        )

    /**
     * 构建并投递通知
     * @param mediaSession - 播放会话
     * @param mediaButtons - Media3 解析出的按钮偏好，卡片自带按钮，这里只在系统接管时作为兜底
     * @param actionFactory - Media3 提供的动作工厂，按钮点击的 PendingIntent 由它生成
     * @param callback - 通知变更回调，投递后必须回填
     * @returns 已投递的通知
     */
    override fun createNotification(
        mediaSession: MediaSession,
        mediaButtons: ImmutableList<CommandButton>,
        actionFactory: MediaNotification.ActionFactory,
        callback: MediaNotification.Provider.Callback,
    ): MediaNotification {
        val player = mediaSession.player
        val metadata = player.mediaMetadata
        val playing = player.isPlaying
        val night = isNightMode()
        val baseColor = if (night) BASE_COLOR_NIGHT else BASE_COLOR_DAY
        val iconColor = if (night) ICON_COLOR_NIGHT else ICON_COLOR_DAY
        val loaded = artworkFor(metadata)
        val actions = buildActions(mediaSession, actionFactory, playing)
        val content = buildCardViews(
            actions = actions,
            playing = playing,
            liked = liked(),
            night = night,
            baseColor = baseColor,
            iconColor = iconColor,
            loaded = loaded,
            title = titleOf(metadata),
            subtitle = subtitleOf(metadata),
        )
        val bigContent = buildCardViews(
            actions = actions,
            playing = playing,
            liked = liked(),
            night = night,
            baseColor = baseColor,
            iconColor = iconColor,
            loaded = loaded,
            title = titleOf(metadata),
            subtitle = subtitleOf(metadata),
        )
        val style = MediaStyleNotificationHelper.MediaStyle(mediaSession)
            .setShowActionsInCompactView(0, 1, 2)
        val builder = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_music)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setSilent(true)
            .setOngoing(playing)
            .setColor(baseColor)
            .setContentTitle(titleOf(metadata))
            .setContentText(subtitleOf(metadata))
            .setContentIntent(mediaSession.sessionActivity)
            .setDeleteIntent(actionFactory.createNotificationDismissalIntent(mediaSession))
            .setStyle(style)
            .setCustomContentView(content)
            .setCustomBigContentView(bigContent)
        actions.forEach { builder.addAction(it) }
        loaded?.let { builder.setLargeIcon(it.cover) }
        if (debuggable) dumpCardPreview(content, baseColor, night)
        val notification = builder.build()
        notificationManager.notify(NOTIFICATION_ID, notification)
        val result = MediaNotification(NOTIFICATION_ID, notification)
        callback.onNotificationChanged(result)
        return result
    }

    /**
     * 调试期把卡片渲染成 PNG，便于在没有真机截图的情况下核对背景、配色与封面比例
     *
     * 只在 debug 包里执行，导出目录为外置私有目录 notif-debug，方便 adb pull 取回比对
     * @param views - 已组装好的卡片布局
     * @param baseColor - 主题底色，先铺底再画卡片，才能看到最左端透出的颜色
     * @param night - 是否暗色主题，决定导出文件名
     */
    private fun dumpCardPreview(views: RemoteViews, baseColor: Int, night: Boolean) {
        runCatching {
            val host = FrameLayout(appContext)
            val card = views.apply(appContext, host)
            val widthSpec = View.MeasureSpec.makeMeasureSpec(cardWidthPx, View.MeasureSpec.EXACTLY)
            val heightSpec =
                View.MeasureSpec.makeMeasureSpec(cardHeightPx, View.MeasureSpec.EXACTLY)
            card.measure(widthSpec, heightSpec)
            card.layout(0, 0, cardWidthPx, cardHeightPx)
            val bitmap = Bitmap.createBitmap(cardWidthPx, cardHeightPx, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            canvas.drawColor(baseColor)
            card.draw(canvas)
            writePng(bitmap, if (night) "card-night.png" else "card-day.png")
        }.onFailure { Log.e(TAG, "导出卡片预览失败", it) }
    }

    /**
     * 调试期导出封面与模糊面板位图，用于核对面板左侧的 alpha 渐隐
     * @param loaded - 已生成的成套位图，为空时不导出
     */
    private fun dumpArtwork(loaded: Artwork?) {
        if (loaded == null) return
        runCatching {
            writePng(loaded.panel, "panel.png")
            writePng(loaded.cover, "cover.png")
        }.onFailure { Log.e(TAG, "导出封面位图失败", it) }
    }

    /**
     * 把位图写到外置私有目录
     * @param bitmap - 待导出的位图
     * @param name - 文件名
     */
    private fun writePng(bitmap: Bitmap, name: String) {
        val dir = appContext.getExternalFilesDir("notif-debug") ?: return
        dir.mkdirs()
        FileOutputStream(File(dir, name)).use { stream ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
        }
    }

    /**
     * 卡片自带按钮，Media3 不需要再处理额外指令
     * @param mediaSession - 播放会话
     * @param customAction - 自定义指令
     * @param extras - 指令参数
     * @returns 是否已处理
     */
    override fun handleCustomCommand(
        mediaSession: MediaSession,
        customAction: String,
        extras: Bundle,
    ): Boolean = false

    /**
     * 读取封面，未命中时在后台生成
     *
     * 命中缓存直接返回，否则排一次后台任务，任务完成后回调 [onCoverReady] 让播放服务重绘通知
     * @param metadata - 当前媒体项元数据
     * @returns 成套封面与面板，未就绪时为 null
     */
    private fun artworkFor(metadata: MediaMetadata): Artwork? {
        val uri = metadata.artworkUri ?: return null
        val key = uri.toString()
        val cached = artwork
        if (cached != null && key == artworkKey) return cached
        startCoverLoad(uri, key)
        return null
    }

    /**
     * 后台解码封面并生成卡片所需的位图
     * @param uri - 封面地址
     * @param key - 缓存键
     */
    private fun startCoverLoad(uri: Uri, key: String) {
        if (!loadingKeys.add(key)) return
        coverExecutor.execute {
            val generated = runCatching {
                val raw = loadCover(uri)
                Artwork(
                    cover = NotificationCardPainter.squareCover(raw, coverSizePx, coverCornerPx.toFloat()),
                    panel = NotificationCardPainter.blurredPanel(raw, panelWidthPx, cardHeightPx, fadeEndRatio),
                )
            }.onFailure { Log.e(TAG, "封面生成失败 $key", it) }.getOrNull()
            if (generated != null) {
                artworkKey = key
                artwork = generated
                if (debuggable) dumpArtwork(generated)
                mainHandler.post { runCatching(onCoverReady) }
            }
            loadingKeys.remove(key)
        }
    }

    /**
     * 构造卡片上的四个按钮动作
     * @param mediaSession - 播放会话
     * @param actionFactory - 动作工厂
     * @param playing - 是否正在播放，决定中间按钮的图标
     * @returns 四个通知动作，顺序为上一首、播放暂停、下一首、收藏
     */
    private fun buildActions(
        mediaSession: MediaSession,
        actionFactory: MediaNotification.ActionFactory,
        playing: Boolean,
    ): List<NotificationCompat.Action> {
        val previous = actionFactory.createCustomAction(
            mediaSession,
            IconCompat.createWithResource(appContext, R.drawable.ic_notif_previous),
            appContext.getString(R.string.notification_action_previous),
            SplayerPlaybackService.ACTION_PREVIOUS,
            Bundle.EMPTY,
        )
        val toggle = actionFactory.createMediaAction(
            mediaSession,
            IconCompat.createWithResource(
                appContext,
                if (playing) R.drawable.ic_notif_pause else R.drawable.ic_notif_play,
            ),
            appContext.getString(R.string.notification_action_play_pause),
            Player.COMMAND_PLAY_PAUSE,
        )
        val next = actionFactory.createCustomAction(
            mediaSession,
            IconCompat.createWithResource(appContext, R.drawable.ic_notif_next),
            appContext.getString(R.string.notification_action_next),
            SplayerPlaybackService.ACTION_NEXT,
            Bundle.EMPTY,
        )
        val like = actionFactory.createCustomAction(
            mediaSession,
            IconCompat.createWithResource(
                appContext,
                if (liked()) R.drawable.ic_notif_heart_filled else R.drawable.ic_notif_heart,
            ),
            appContext.getString(
                if (liked()) R.string.notification_action_unlike
                else R.string.notification_action_like,
            ),
            SplayerPlaybackService.ACTION_TOGGLE_LIKE,
            Bundle.EMPTY,
        )
        return listOf(previous, toggle, next, like)
    }

    /**
     * 组装 RemoteViews 卡片
     * @param actions - 四个按钮动作，点击全部转成 PendingIntent
     * @param playing - 是否正在播放
     * @param liked - 是否已收藏
     * @param night - 是否暗色主题
     * @param baseColor - 主题底色，最左端露出的颜色
     * @param iconColor - 按钮图标颜色
     * @param loaded - 封面与面板，为空时只显示底色
     * @param title - 标题文本
     * @param subtitle - 副标题文本
     * @returns 可投递的 RemoteViews
     */
    private fun buildCardViews(
        actions: List<NotificationCompat.Action>,
        playing: Boolean,
        liked: Boolean,
        night: Boolean,
        baseColor: Int,
        iconColor: Int,
        loaded: Artwork?,
        title: CharSequence,
        subtitle: CharSequence,
    ): RemoteViews {
        val views = RemoteViews(appContext.packageName, R.layout.notification_card)
        views.setInt(R.id.notif_card_root, "setBackgroundColor", baseColor)
        views.setTextViewText(R.id.notif_card_title, title)
        views.setTextViewText(R.id.notif_card_subtitle, subtitle)
        views.setTextColor(
            R.id.notif_card_title,
            if (night) TEXT_COLOR_NIGHT else TEXT_COLOR_DAY,
        )
        views.setTextColor(
            R.id.notif_card_subtitle,
            if (night) SUBTITLE_COLOR_NIGHT else SUBTITLE_COLOR_DAY,
        )
        if (loaded != null) {
            views.setViewVisibility(R.id.notif_card_background, View.VISIBLE)
            views.setImageViewBitmap(R.id.notif_card_background, loaded.panel)
            views.setViewVisibility(R.id.notif_card_cover, View.VISIBLE)
            views.setImageViewBitmap(R.id.notif_card_cover, loaded.cover)
        } else {
            views.setViewVisibility(R.id.notif_card_background, View.GONE)
            views.setViewVisibility(R.id.notif_card_cover, View.GONE)
        }
        views.setImageViewResource(
            R.id.notif_card_play,
            if (playing) R.drawable.ic_notif_pause else R.drawable.ic_notif_play,
        )
        views.setImageViewResource(
            R.id.notif_card_like,
            if (liked) R.drawable.ic_notif_heart_filled else R.drawable.ic_notif_heart,
        )
        bindAction(views, R.id.notif_card_previous, actions[0], iconColor)
        bindAction(views, R.id.notif_card_play, actions[1], iconColor)
        bindAction(views, R.id.notif_card_next, actions[2], iconColor)
        bindAction(views, R.id.notif_card_like, actions[3], iconColor)
        return views
    }

    /**
     * 把动作的 PendingIntent 绑到卡片按钮上
     * @param views - 卡片布局
     * @param viewId - 按钮 id
     * @param action - 对应动作
     * @param iconColor - 图标颜色，由主题决定
     */
    private fun bindAction(
        views: RemoteViews,
        viewId: Int,
        action: NotificationCompat.Action,
        iconColor: Int,
    ) {
        views.setOnClickPendingIntent(viewId, action.actionIntent)
        views.setInt(viewId, "setColorFilter", iconColor)
        views.setContentDescription(viewId, action.title)
    }

    /**
     * 通知标题：歌词标题模式下用当前歌词行，否则用曲名
     * @param metadata - 当前媒体项元数据
     * @returns 标题文本
     */
    private fun titleOf(metadata: MediaMetadata): CharSequence {
        val lyric = lyricText()
        if (lyricAsTitle() && lyric.isNotEmpty()) return lyric
        return metadata.title ?: ""
    }

    /**
     * 通知副标题：默认「歌手 · 歌词行」，歌词标题模式下换成「曲名 · 歌手」
     * @param metadata - 当前媒体项元数据
     * @returns 副标题文本
     */
    private fun subtitleOf(metadata: MediaMetadata): CharSequence {
        val title = metadata.title?.toString().orEmpty()
        val artist = metadata.artist?.toString().orEmpty()
        val lyric = lyricText()
        if (lyricAsTitle()) {
            return listOf(title, artist).filter { it.isNotEmpty() }.joinToString(" · ")
                .ifEmpty { lyric }
        }
        return when {
            artist.isNotEmpty() && lyric.isNotEmpty() -> "$artist · $lyric"
            artist.isNotEmpty() -> artist
            lyric.isNotEmpty() -> lyric
            else -> metadata.albumTitle?.toString().orEmpty()
        }
    }

    /**
     * 是否暗色主题
     * @returns 系统当前是否处于深色模式
     */
    private fun isNightMode(): Boolean =
        (appContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES

    /**
     * dp 转像素
     * @param value - dp 数值
     * @returns 像素值
     */
    private fun dp(value: Int): Int = (value * density).toInt()

    private companion object {
        private const val TAG = "SplayerNtf"

        /** 通道 id，沿用旧通道以保留用户的通道设置 */
        private const val CHANNEL_ID = "splayer_playback"

        /** 通知 id，与 Media3 默认值一致 */
        private const val NOTIFICATION_ID = 1001

        /** 卡片高度 */
        private const val CARD_HEIGHT_DP = 120

        /** 封面显示边长 */
        private const val COVER_SIZE_DP = 96

        /** 通知栏左右边距合计，仅用于估算卡片宽度 */
        private const val CARD_SIDE_MARGIN_DP = 24

        /** 封面圆角 */
        private const val COVER_CORNER_DP = 10

        /** 亮色模式底色，白偏浅灰 */
        private const val BASE_COLOR_DAY = 0xFFF5F5F7.toInt()

        /** 暗色模式底色，近黑深灰 */
        private const val BASE_COLOR_NIGHT = 0xFF131316.toInt()

        /** 亮色模式标题色 */
        private const val TEXT_COLOR_DAY = 0xFF16161A.toInt()

        /** 暗色模式标题色 */
        private const val TEXT_COLOR_NIGHT = 0xFFFFFFFF.toInt()

        /** 亮色模式副标题色 */
        private const val SUBTITLE_COLOR_DAY = 0xFF5E5E66.toInt()

        /** 暗色模式副标题色 */
        private const val SUBTITLE_COLOR_NIGHT = 0xFFB6B6BD.toInt()

        /** 亮色模式按钮图标色 */
        private const val ICON_COLOR_DAY = 0xFF232326.toInt()

        /** 暗色模式按钮图标色 */
        private const val ICON_COLOR_NIGHT = 0xFFFFFFFF.toInt()
    }
}
