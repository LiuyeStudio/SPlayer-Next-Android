package com.splayer.next.plugins

import android.Manifest
import android.app.ActivityManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.media3.common.AudioAttributes
import android.media.MediaMetadataRetriever
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.media.audiofx.Visualizer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.BitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.ListeningExecutorService
import com.google.common.util.concurrent.MoreExecutors
import com.splayer.next.R
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * 原生播放事件出口
 *
 * 播放实现在前台服务里，插件只负责把服务的事件转发给 WebView。两者同一进程，
 * 通过这个单例挂载引用，避免为一次事件走 AIDL 或广播
 */
internal object SplayerPlayerBridge {
    /** 事件接收方，由插件在加载时注册 */
    interface Sink {
        /**
         * 推送一条原生事件
         * @param event - 事件名，与渲染层 `plugins/player.ts` 中的事件名一致
         * @param payload - 事件负载
         */
        fun emit(event: String, payload: JSObject)
    }

    /** 当前插件的事件接收方，未注册时事件直接丢弃 */
    @Volatile
    var sink: Sink? = null

    /** 当前播放服务实例，未启动时为 null */
    @Volatile
    var service: SplayerPlaybackService? = null

    /**
     * 推送事件
     * @param event - 事件名
     * @param payload - 事件负载
     */
    fun emit(event: String, payload: JSObject) {
        sink?.emit(event, payload)
    }
}

/**
 * 前台播放服务
 *
 * 播放器必须活在服务里：WebView 退到后台甚至 Activity 被回收后，音频与通知栏控制要继续可用。
 * MediaSessionService 会在开始播放时把自身提升为前台服务，通知栏与锁屏控制由 Media3 生成
 */
class SplayerPlaybackService : MediaSessionService() {
    companion object {
        /** 位置推送间隔，与渲染层 5Hz 的节流节奏保持一致 */
        private const val POSITION_INTERVAL_MS = 200L

        /** 载入超时，超过后按失败返回，避免渲染层一直等待 */
        private const val PREPARE_TIMEOUT_MS = 15_000L

        /** FFT 推送的频段数，渲染层按索引读取，缺失索引按 0 处理 */
        private const val FFT_BINS = 64

        /** 频谱归一化上限，经验值，让常见音量落在 0..1 区间 */
        private const val FFT_SCALE = 60.0

        /** 通知栏点击回到应用时的请求码 */
        private const val REQUEST_OPEN_APP = 1001

        /** 自定义会话指令：下一首，队列真值在渲染层，原生只负责把意图抛回去 */
        const val ACTION_NEXT = "com.splayer.next.action.NEXT"

        /** 自定义会话指令：上一首 */
        const val ACTION_PREVIOUS = "com.splayer.next.action.PREVIOUS"

        /** 自定义会话指令：收藏当前曲目 */
        const val ACTION_TOGGLE_LIKE = "com.splayer.next.action.TOGGLE_LIKE"

        /** 通知栏歌词的刷新间隔，逐字歌词按行推送，合并到这个节奏足够跟手且不会闪烁 */
        private const val NOTIFICATION_REFRESH_INTERVAL_MS = 500L

        /** 通知栏歌词行最大字符数，超出截断，避免把通知栏挤满 */
        private const val LYRIC_TEXT_LIMIT = 40

        /** 需要向控制器声明的自定义指令，通知栏按钮据此出现在会话里 */
        private val CUSTOM_SESSION_ACTIONS = listOf(ACTION_PREVIOUS, ACTION_NEXT, ACTION_TOGGLE_LIKE)
    }

    /** 播放器实例，服务销毁时释放 */
    private var player: ExoPlayer? = null

    /** 媒体会话，负责通知栏、锁屏与蓝牙控制 */
    private var session: MediaSession? = null

    /** 通知栏展示的当前歌词行，空串表示无歌词，由渲染层推送 */
    @Volatile
    private var lyricLine: String = ""

    /** 紧随当前行的下一条歌词，无歌词时为空串 */
    @Volatile
    private var lyricNextLine: String = ""

    /** 是否已排队一次通知重绘，用于把高频歌词推送合并成一次刷新 */
    private var notificationRefreshPending = false

    /** 通知正文用的歌词文本：首句还没开始时用下一条占位，避免正文只剩歌手 */
    private val notificationLyric: String
        get() = if (lyricLine.isNotEmpty()) lyricLine else lyricNextLine

    /** 是否把歌词行当作通知标题，曲名与歌手随之移到副标题 */
    @Volatile
    private var lyricAsTitle: Boolean = false

    /** 当前曲目是否已收藏，通知卡片据此切换爱心图标 */
    @Volatile
    private var likedCurrent: Boolean = false

    /** 系统均衡器，跟随播放会话 id 创建 */
    private var equalizer: Equalizer? = null

    /** 前置增益，ExoPlayer 没有独立的前置放大环节，用响度增强近似 */
    private var loudness: LoudnessEnhancer? = null

    /** 频谱采集器，仅在渲染层申请时创建 */
    private var visualizer: Visualizer? = null

    /** 当前载入批次标识，随事件一起下发，渲染层据此丢弃过期推送 */
    private var currentToken: String = ""

    /** 载入结果回调，非 null 表示正在等待 READY */
    private var onPrepared: ((JSObject) -> Unit)? = null

    /** 载入失败回调 */
    private var onPrepareFailed: ((String) -> Unit)? = null

    /** 位置轮询句柄 */
    private val mainHandler = Handler(Looper.getMainLooper())

    /** 位置轮询任务，仅在播放中运行 */
    private val positionTask = object : Runnable {
        override fun run() {
            val exo = player ?: return
            if (!exo.isPlaying) return
            val payload = JSObject()
            payload.put("position", exo.currentPosition)
            payload.put("duration", max(0L, exo.duration))
            payload.put("token", currentToken)
            SplayerPlayerBridge.emit("position", payload)
            mainHandler.postDelayed(this, POSITION_INTERVAL_MS)
        }
    }

    /** 播放器监听，负责把状态变化翻译成事件 */
    private val playerListener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            when (playbackState) {
                Player.STATE_READY -> {
                    resolvePrepared()
                    emitStateChanged()
                }

                Player.STATE_ENDED -> {
                    emitStateChanged()
                    val payload = JSObject()
                    payload.put("token", currentToken)
                    SplayerPlayerBridge.emit("ended", payload)
                }

                Player.STATE_IDLE, Player.STATE_BUFFERING -> emitStateChanged()
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            emitStateChanged()
            mainHandler.removeCallbacks(positionTask)
            if (isPlaying) {
                mainHandler.postDelayed(positionTask, POSITION_INTERVAL_MS)
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            val failed = onPrepareFailed
            clearPrepared()
            val payload = JSObject()
            payload.put("message", describeError(error))
            payload.put("token", currentToken)
            httpStatusOf(error)?.let { payload.put("httpStatus", it) }
            SplayerPlayerBridge.emit("error", payload)
            failed?.invoke(describeError(error))
            emitStateChanged()
        }
    }

    /** 会话回调，接受控制器并把自定义指令转成事件 */
    private val sessionCallback = object : MediaSession.Callback {
        /**
         * 接受控制器并声明自定义指令
         *
         * 通知栏的上一首/下一首/收藏走自定义会话指令，不在这里声明的话控制器看不到这些指令，
         * 对应的按钮会被 Media3 的显示约束过滤掉
         * @param session - 当前会话
         * @param controller - 发起连接的控制器
         * @returns 连接结果
         */
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): MediaSession.ConnectionResult {
            val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
            for (action in CUSTOM_SESSION_ACTIONS) commands.add(SessionCommand(action, Bundle.EMPTY))
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(commands.build())
                .build()
        }

        /**
         * 拦截通知栏与锁屏的上一首/下一首
         *
         * 播放列表里只有当前这一首，交给 ExoPlayer 处理只会空转。这里统一转成事件，
         * 由渲染层的队列真值裁决切哪一首，并返回失败避免播放器自行改动媒体项
         * @param session - 当前会话
         * @param controller - 发起指令的控制器
         * @param playerCommand - 被请求的播放器指令
         * @returns 已接管时返回失败，其余指令按默认放行
         */
        override fun onPlayerCommandRequest(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            playerCommand: Int,
        ): Int {
            val type = when (playerCommand) {
                Player.COMMAND_SEEK_TO_NEXT,
                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                -> "next"

                Player.COMMAND_SEEK_TO_PREVIOUS,
                Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                -> "prev"

                else -> return SessionResult.RESULT_SUCCESS
            }
            val payload = JSObject()
            payload.put("type", type)
            SplayerPlayerBridge.emit("command", payload)
            return SessionResult.RESULT_ERROR_NOT_SUPPORTED
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
        ): ListenableFuture<MutableList<MediaItem>> {
            val resolved = mediaItems.map { item ->
                val uri = item.requestMetadata.mediaUri ?: item.localConfiguration?.uri
                if (uri == null) item else item.buildUpon().setUri(uri).build()
            }
            return Futures.immediateFuture(resolved.toMutableList())
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle,
        ): ListenableFuture<SessionResult> {
            val type = when (customCommand.customAction) {
                ACTION_NEXT -> "next"
                ACTION_PREVIOUS -> "prev"
                ACTION_TOGGLE_LIKE -> "toggleLike"
                else -> null
            }
            if (type != null) {
                val payload = JSObject()
                payload.put("type", type)
                SplayerPlayerBridge.emit("command", payload)
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }
    }

    override fun onCreate() {
        super.onCreate()
        SplayerPlayerBridge.service = this

        val attributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        val exo = ExoPlayer.Builder(this).build()
        exo.setAudioAttributes(attributes, true)
        exo.setHandleAudioBecomingNoisy(true)
        // 息屏后 CPU 与网络会被系统挂起，缓冲耗尽就会断流；清单已声明 WAKE_LOCK，这里让播放期间持有唤醒锁
        exo.setWakeMode(C.WAKE_MODE_NETWORK)
        exo.addListener(playerListener)
        player = exo

        val sessionBuilder = MediaSession.Builder(this, exo).setCallback(sessionCallback)
        val loader = NotificationBitmapLoader(this, httpClient())
        sessionBuilder.setBitmapLoader(loader)
        val mediaSession = sessionBuilder.build()
        packageManager.getLaunchIntentForPackage(packageName)?.let { launch ->
            val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            val pending = PendingIntent.getActivity(this, REQUEST_OPEN_APP, launch, flags)
            mediaSession.setSessionActivity(pending)
        }
        session = mediaSession
        mediaSession.setMediaButtonPreferences(buildMediaButtons(liked = false))
        setMediaNotificationProvider(
            SplayerMediaNotificationProvider(
                context = this,
                lyricText = { notificationLyric },
                lyricAsTitle = { lyricAsTitle },
                liked = { likedCurrent },
                loadCover = { uri -> loader.loadBlocking(uri) },
                onCoverReady = { refreshNotificationNow() },
            ),
        )
        addSession(mediaSession)
        // Android 12+ 禁止后台应用重新进入前台服务，Media3 遇到该异常默认静默吞掉；
        // 接一份日志，真机复现时能直接从 logcat 判断后台播放是否被系统拦下
        setListener(
            object : MediaSessionService.Listener {
                override fun onForegroundServiceStartNotAllowedException() {
                    Log.w(
                        "SplayerPlaybackService",
                        "系统拒绝重新进入前台服务，后台播放可能随时被回收",
                    )
                }
            },
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (player?.isPlaying != true) {
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(positionTask)
        clearPrepared()
        releaseVisualizer()
        releaseEqualizer()
        session?.release()
        session = null
        player?.release()
        player = null
        if (SplayerPlayerBridge.service === this) {
            SplayerPlayerBridge.service = null
        }
        super.onDestroy()
    }

    /**
     * 载入一个音源并等待可播放
     * @param url - 已解析的音源地址，可为 http(s)、file、content
     * @param headers - 流媒体鉴权头，本地文件传空
     * @param token - 批次标识，随事件回传
     * @param autoPlay - 就绪后是否立即播放
     * @param onReady - 可播放回调，携带时长与格式
     * @param onFailed - 失败回调
     */
    fun prepare(
        url: String,
        headers: Map<String, String>,
        token: String,
        autoPlay: Boolean,
        onReady: (JSObject) -> Unit,
        onFailed: (String) -> Unit,
    ) {
        val exo = player
        if (exo == null) {
            onFailed("播放器尚未初始化")
            return
        }
        currentToken = token
        onPrepared = onReady
        onPrepareFailed = onFailed
        // 换歌立刻清掉上一首的歌词，等渲染层推送新歌词后再显示
        lyricLine = ""
        lyricNextLine = ""

        val item = MediaItem.Builder()
            .setUri(resolveUri(url))
            .setMediaId(token)
            .setMediaMetadata(MediaMetadata.EMPTY)
            .build()
        val httpFactory = OkHttpDataSource.Factory(httpClient())
            .setDefaultRequestProperties(headers)
        val dataSource = DefaultDataSource.Factory(this, httpFactory)
        val source = ProgressiveMediaSource.Factory(dataSource).createMediaSource(item)

        exo.setMediaSource(source)
        exo.playWhenReady = autoPlay
        exo.prepare()

        mainHandler.postDelayed({ failPrepared("载入超时") }, PREPARE_TIMEOUT_MS)
    }

    /** 开始播放 */
    fun play() {
        player?.play()
    }

    /** 暂停播放 */
    fun pause() {
        player?.pause()
    }

    /** 停止播放并清空媒体项，事件里的 token 随之失效 */
    fun stop() {
        val exo = player ?: return
        exo.stop()
        exo.clearMediaItems()
        mainHandler.removeCallbacks(positionTask)
        currentToken = ""
        emitStateChanged()
    }

    /**
     * 跳转到指定位置
     * @param positionMs - 目标毫秒位置
     */
    fun seekTo(positionMs: Long) {
        player?.seekTo(max(0L, positionMs))
    }

    /**
     * 设置音量
     * @param volume - 0..1 的线性音量
     */
    fun setVolume(volume: Float) {
        player?.volume = volume.coerceIn(0f, 1f)
    }

    /**
     * 设置播放速度
     *
     * ExoPlayer 变速默认保持音调，因此渲染层的变调同步开关在 Android 上总是成立
     * @param speed - 0.5..2 之间的倍率
     */
    fun setSpeed(speed: Float) {
        player?.setPlaybackSpeed(speed.coerceIn(0.25f, 4f))
    }

    /**
     * 生成状态快照
     * @returns 与 `NativePlayerStatus` 对应的对象
     */
    fun statusSnapshot(): JSObject {
        val exo = player
        val payload = JSObject()
        payload.put("state", if (exo == null) "idle" else stateOf(exo))
        payload.put("position", exo?.currentPosition ?: 0L)
        payload.put("duration", max(0L, exo?.duration ?: 0L))
        payload.put("volume", (exo?.volume ?: 1f).toDouble())
        payload.put("token", currentToken)
        return payload
    }

    /**
     * 开关频谱推送
     * @param enabled - true 时创建采集器，false 时释放
     */
    fun setFftEnabled(enabled: Boolean) {
        if (!enabled) {
            releaseVisualizer()
            return
        }
        val exo = player ?: return
        if (visualizer != null) return
        val sessionId = exo.audioSessionId
        if (sessionId == C.AUDIO_SESSION_ID_UNSET) {
            mainHandler.postDelayed({ setFftEnabled(true) }, POSITION_INTERVAL_MS)
            return
        }
        val meter = Visualizer(sessionId)
        meter.captureSize = Visualizer.getCaptureSizeRange()[1]
        meter.setDataCaptureListener(
            object : Visualizer.OnDataCaptureListener {
                override fun onWaveFormDataCapture(
                    visualizer: Visualizer?,
                    waveform: ByteArray?,
                    samplingRate: Int,
                ) {
                    if (waveform == null) return
                    val spectrum = spectrumOf(waveform)
                    val payload = JSObject()
                    payload.put("ldata", spectrum)
                    payload.put("rdata", spectrum)
                    SplayerPlayerBridge.emit("fftData", payload)
                }

                override fun onFftDataCapture(visualizer: Visualizer?, fft: ByteArray?, samplingRate: Int) = Unit
            },
            Visualizer.getMaxCaptureRate() / 2,
            true,
            false,
        )
        meter.enabled = true
        visualizer = meter
    }

    /**
     * 整组下发均衡器设置
     * @param enabled - 是否启用均衡
     * @param bands - 十个频段增益，单位 dB
     * @param preamp - 前置增益，单位 dB
     */
    fun applyEqualizer(enabled: Boolean, bands: FloatArray, preamp: Float) {
        val exo = player ?: return
        val sessionId = exo.audioSessionId
        if (sessionId == C.AUDIO_SESSION_ID_UNSET) return
        val meter = equalizer ?: runCatching { Equalizer(0, sessionId) }.getOrNull()?.also {
            equalizer = it
        } ?: return
        val range = meter.bandLevelRange
        val minLevel = range[0].toInt()
        val maxLevel = range[1].toInt()
        val count = min(bands.size, meter.numberOfBands.toInt())
        for (index in 0 until count) {
            val level = (bands[index] * 100).toInt().coerceIn(minLevel, maxLevel)
            meter.setBandLevel(index.toShort(), level.toShort())
        }

        loudness?.release()
        val gain = runCatching { LoudnessEnhancer(sessionId) }.getOrNull()
        loudness = gain
        gain?.setTargetGain((preamp * 100).toInt().coerceAtLeast(0))

        val active = enabled && count > 0
        meter.enabled = active
        if (gain != null) gain.enabled = enabled && preamp != 0f
    }

    /**
     * 更新通知栏元数据
     *
     * Media3 的通知栏直接读当前媒体项的元数据，因此在播时替换媒体项让通知栏刷新，
     * 替换完成后回到原来的播放位置
     * @param metadata - 曲目元数据
     * @param liked - 当前曲目是否已收藏
     */
    fun applyNowPlaying(metadata: MediaMetadata, liked: Boolean) {
        val exo = player ?: return
        val current = exo.currentMediaItem ?: return
        val index = exo.currentMediaItemIndex
        val position = exo.currentPosition
        val wasPlaying = exo.isPlaying
        likedCurrent = liked
        exo.replaceMediaItem(index, current.buildUpon().setMediaMetadata(metadata).build())
        exo.seekTo(position)
        if (wasPlaying) exo.play()
        session?.setMediaButtonPreferences(buildMediaButtons(liked))
    }

    /**
     * 更新通知栏展示的歌词行
     *
     * 渲染层只在歌词行变化时推送，这里再比较一次文本并合并 500ms 内的多次调用，
     * 避免逐字歌词把通知反复重建
     * @param line - 当前歌词行，空串表示无歌词
     * @param next - 紧随其后的歌词行，无歌词时为空串
     * @param asTitle - 是否把歌词行当作标题，曲名与歌手移到副标题
     */
    fun updateNotificationLyric(line: String, next: String, asTitle: Boolean) {
        val trimmed = line.trim().let { text ->
            if (text.length > LYRIC_TEXT_LIMIT) "${text.take(LYRIC_TEXT_LIMIT)}…" else text
        }
        val nextTrimmed = next.trim()
        if (trimmed == lyricLine && nextTrimmed == lyricNextLine && asTitle == lyricAsTitle) return
        lyricLine = trimmed
        lyricNextLine = nextTrimmed
        lyricAsTitle = asTitle
        scheduleNotificationRefresh()
    }

    /** 把歌词刷新合并成一次通知重绘，只在文本真的变化后才会走到这里 */
    private fun scheduleNotificationRefresh() {
        if (notificationRefreshPending) return
        notificationRefreshPending = true
        mainHandler.postDelayed({
            notificationRefreshPending = false
            refreshNotificationNow()
        }, NOTIFICATION_REFRESH_INTERVAL_MS)
    }

    /** 立即重绘一次通知，封面生成完毕或非歌词状态变化时调用 */
    private fun refreshNotificationNow() {
        val active = session ?: return
        if (!isSessionAdded(active)) return
        // 后台重绘时 Media3 会先按当前状态决定是否保留前台服务，若这时不在播放就退出前台态；
        // 而 Android 12+ 不允许后台应用再提升回前台服务，服务退化成普通后台进程后会被系统回收
        if (!isActivityVisible() && !hasOngoingPlayback()) return
        runCatching { onUpdateNotificationAsync(active, false) }
    }

    /**
     * 判断应用界面当前是否在前台
     * @returns 进程处于前台优先级时为 true，只有前台服务在跑时返回 false
     */
    private fun isActivityVisible(): Boolean {
        val info = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(info)
        return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }

    /**
     * 判断播放器是否处于需要保持前台服务的状态
     * @returns 已请求播放且处于就绪或缓冲中时为 true
     */
    private fun hasOngoingPlayback(): Boolean {
        val exo = player ?: return false
        if (!exo.playWhenReady) return false
        val state = exo.playbackState
        return state == Player.STATE_BUFFERING || state == Player.STATE_READY
    }

    /**
     * 构造通知栏按钮
     *
     * 上一首/下一首/收藏走自定义会话指令：队列真值在渲染层，播放器只有一个媒体项，
     * 用播放器指令会被判定为不可用而隐藏；四个按钮始终保留，能否切歌由渲染层裁决
     * @param liked - 当前曲目是否已收藏
     * @returns 供会话使用的按钮列表
     */
    private fun buildMediaButtons(liked: Boolean): List<CommandButton> = listOf(
        CommandButton.Builder(CommandButton.ICON_SKIP_BACK)
            .setSessionCommand(SessionCommand(ACTION_PREVIOUS, Bundle.EMPTY))
            .setSlots(CommandButton.SLOT_BACK)
            .setDisplayName(getString(R.string.notification_action_previous))
            .build(),
        CommandButton.Builder()
            .setPlayerCommand(Player.COMMAND_PLAY_PAUSE)
            .setSlots(CommandButton.SLOT_CENTRAL)
            .setDisplayName(getString(R.string.notification_action_play_pause))
            .build(),
        CommandButton.Builder(CommandButton.ICON_SKIP_FORWARD)
            .setSessionCommand(SessionCommand(ACTION_NEXT, Bundle.EMPTY))
            .setSlots(CommandButton.SLOT_FORWARD)
            .setDisplayName(getString(R.string.notification_action_next))
            .build(),
        CommandButton.Builder(
            if (liked) CommandButton.ICON_HEART_FILLED else CommandButton.ICON_HEART_UNFILLED,
        )
            .setSessionCommand(SessionCommand(ACTION_TOGGLE_LIKE, Bundle.EMPTY))
            .setSlots(CommandButton.SLOT_OVERFLOW)
            .setDisplayName(
                getString(
                    if (liked) R.string.notification_action_unlike
                    else R.string.notification_action_like,
                ),
            )
            .build(),
    )

    /**
     * 解析 WebView 侧传入的地址
     *
     * Capacitor 把本地文件包装成 `https://localhost/_capacitor_file_/...`，
     * ExoPlayer 无法经本地服务访问，需要还原成 file 或 content 协议
     * @param raw - 渲染层传入的地址
     * @returns 原生可直接打开的 Uri
     */
    private fun resolveUri(raw: String): Uri = resolveCompatUri(raw)

    /**
     * 复用的 OkHttp 客户端，跟随媒体数据传输
     * @returns OkHttp 客户端
     */
    private fun httpClient(): OkHttpClient = OkHttpClient.Builder()
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    /**
     * 把播放器状态翻译成渲染层的状态名
     * @param exo - 播放器
     * @returns `NativePlaybackState` 取值
     */
    private fun stateOf(exo: Player): String = when (exo.playbackState) {
        Player.STATE_IDLE -> "idle"
        Player.STATE_BUFFERING -> "buffering"
        Player.STATE_READY -> if (exo.isPlaying) "playing" else "paused"
        Player.STATE_ENDED -> "stopped"
        else -> "idle"
    }

    /** 推送一次状态事件 */
    private fun emitStateChanged() {
        SplayerPlayerBridge.emit("stateChanged", statusSnapshot())
    }

    /** 就绪后把时长与格式回给渲染层 */
    private fun resolvePrepared() {
        val callback = onPrepared ?: return
        clearPrepared()
        val exo = player ?: return
        val payload = JSObject()
        payload.put("duration", max(0L, exo.duration))
        describeFormat(exo)?.let { format ->
            payload.put("format", format.first)
            payload.put("sampleRate", format.second)
        }
        callback(payload)
    }

    /**
     * 载入失败时回传错误
     * @param message - 错误描述
     */
    private fun failPrepared(message: String) {
        val callback = onPrepareFailed
        clearPrepared()
        callback?.invoke(message)
    }

    /** 清空载入回调 */
    private fun clearPrepared() {
        onPrepared = null
        onPrepareFailed = null
    }

    /**
     * 从当前音轨读取编码格式与采样率
     * @param exo - 播放器
     * @returns 格式名与采样率，读不到时为 null
     */
    private fun describeFormat(exo: ExoPlayer): Pair<String, Long>? {
        val groups = exo.currentTrackGroups
        for (groupIndex in 0 until groups.length) {
            val group = groups.get(groupIndex)
            for (trackIndex in 0 until group.length) {
                val format = group.getFormat(trackIndex)
                if (MimeTypes.getTrackType(format.sampleMimeType) != C.TRACK_TYPE_AUDIO) continue
                val name = formatName(format.sampleMimeType)
                val rate = format.sampleRate?.toLong() ?: 0L
                if (name != null) return name to rate
            }
        }
        return null
    }

    /**
     * 把 MIME 类型映射成常见扩展名
     * @param mimeType - 音轨 MIME 类型
     * @returns 扩展名，未知时返回 null
     */
    private fun formatName(mimeType: String?): String? = when (mimeType) {
        MimeTypes.AUDIO_MPEG -> "mp3"
        MimeTypes.AUDIO_FLAC -> "flac"
        MimeTypes.AUDIO_AAC, MimeTypes.AUDIO_MP4 -> "m4a"
        MimeTypes.AUDIO_WAV, MimeTypes.AUDIO_RAW -> "wav"
        MimeTypes.AUDIO_OGG -> "ogg"
        MimeTypes.AUDIO_OPUS -> "opus"
        else -> null
    }

    /**
     * 从异常链里找出 HTTP 状态码，渲染层据此区分鉴权失败与网络故障
     * @param error - 播放异常
     * @returns 状态码，找不到时为 null
     */
    private fun httpStatusOf(error: PlaybackException): Int? {
        var cause: Throwable? = error
        var depth = 0
        while (cause != null && depth < 6) {
            if (cause is HttpDataSource.InvalidResponseCodeException) return cause.responseCode
            cause = cause.cause
            depth++
        }
        return null
    }

    /**
     * 拼接异常描述，带上 `[HttpStatus:N]` 前缀让渲染层能区分取流被拒与网络故障
     * @param error - 播放异常
     * @returns 事件 message 与失败回调使用的描述
     */
    private fun describeError(error: PlaybackException): String {
        val name = PlaybackException.getErrorCodeName(error.errorCode)
        val detail = error.message ?: "播放失败"
        val status = httpStatusOf(error)
        return if (status != null) "[HttpStatus:$status] $name: $detail" else "$name: $detail"
    }

    /** 释放频谱采集器 */
    private fun releaseVisualizer() {
        visualizer?.let { meter ->
            runCatching {
                meter.enabled = false
                meter.release()
            }
        }
        visualizer = null
    }

    /** 释放均衡器与前置增益 */
    private fun releaseEqualizer() {
        equalizer?.let { meter ->
            runCatching {
                meter.enabled = false
                meter.release()
            }
        }
        equalizer = null
        loudness?.let { gain ->
            runCatching {
                gain.enabled = false
                gain.release()
            }
        }
        loudness = null
    }

    /**
     * 对波形做粗略的频域拆分
     *
     * 只取低频段且做抽样，够驱动频谱柱状图，避免在主线程上做完整 DFT
     * @param waveform - 8 位无符号波形
     * @returns 0..1 归一化后的频段能量
     */
    private fun spectrumOf(waveform: ByteArray): JSArray {
        val total = waveform.size
        val stride = max(1, total / 256)
        val output = JSArray()
        val binSize = max(1, (total / 2) / FFT_BINS)
        for (bin in 0 until FFT_BINS) {
            val target = bin * binSize
            val omega = 2.0 * PI * target / total
            var real = 0.0
            var imaginary = 0.0
            var index = 0
            while (index < total) {
                val sample = (waveform[index].toInt() and 0xFF) - 128
                real += sample * cos(omega * index)
                imaginary -= sample * sin(omega * index)
                index += stride
            }
            val magnitude = sqrt(real * real + imaginary * imaginary) / total
            output.put(min(1.0, magnitude / FFT_SCALE))
        }
        return output
    }
}


/**
 * 通知栏封面加载器
 *
 * Media3 只有在会话配置了 BitmapLoader 时才会去取封面位图，没配置时通知栏的 largeIcon 永远为空。
 * 这里用稳定 API 的 [BitmapLoader] 接口实现，覆盖本地文件、ContentResolver 与远程图片三条路径，
 * 并对同一个 artworkUri 缓存一张位图，避免歌词重绘通知时反复解码同一张图
 * @param context - 应用上下文，用于解析 content 协议
 * @param client - 复用的 OkHttp 客户端，负责远程封面下载
 */
private class NotificationBitmapLoader(
    private val context: Context,
    private val client: OkHttpClient,
) : BitmapLoader {
    /** 单条封面缓存，键为 artworkUri */
    @Volatile
    private var cachedKey: String? = null

    @Volatile
    private var cachedBitmap: Bitmap? = null

    private val executor: ListeningExecutorService =
        MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor())

    /**
     * 声明支持的图片类型
     * @param mimeType - 图片的 MIME 类型
     * @returns 是否为图片类型
     */
    override fun supportsMimeType(mimeType: String): Boolean {
        Log.i(TAG, "supportsMimeType mime=$mimeType")
        return mimeType.startsWith("image/")
    }

    /**
     * 解码内存中的图片数据
     * @param data - 图片字节
     * @returns 解码后的位图
     */
    override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> {
        Log.i(TAG, "decodeBitmap bytes=${data.size}")
        return executor.submit(Callable { runLogged("decodeBitmap") { decodeBytes(data) } })
    }

    /**
     * 按 Uri 读取封面
     * @param uri - 封面地址，支持 file、content 与 http(s)
     * @returns 位图，失败时以异常结束
     */
    override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> {
        val key = uri.toString()
        Log.i(TAG, "loadBitmap uri=$key")
        val cached = cachedBitmap
        if (cached != null && key == cachedKey) {
            Log.i(TAG, "loadBitmap 命中缓存 ${cached.width}x${cached.height}")
            return Futures.immediateFuture(cached)
        }
        return executor.submit(Callable { runLogged("loadBitmap") { loadAndCache(uri, key) } })
    }

    /**
     * 阻塞读取封面，供通知卡片在后台线程取用
     *
     * 与 [loadBitmap] 共用同一份缓存，命中时不重复下载或解码
     * @param uri - 封面地址
     * @returns 位图
     */
    fun loadBlocking(uri: Uri): Bitmap {
        val key = uri.toString()
        val cached = cachedBitmap
        if (cached != null && key == cachedKey) return cached
        return loadAndCache(uri, key)
    }

    /**
     * 在后台线程执行读取并记录失败原因
     * @param action - 日志里的动作名
     * @param block - 实际读取逻辑
     * @returns 位图
     */
    private fun <T> runLogged(action: String, block: () -> T): T =
        try {
            block()
        } catch (error: Exception) {
            Log.e(TAG, "$action 失败", error)
            throw error
        }

    /**
     * 读取并缓存封面，命中缓存前先按协议分流
     * @param uri - 封面地址
     * @param key - 缓存键
     * @returns 位图
     */
    private fun loadAndCache(uri: Uri, key: String): Bitmap {
        Log.i(TAG, "loadAndCache scheme=${uri.scheme} key=$key")
        val bitmap = when (uri.scheme) {
            "http", "https" -> decodeBytes(download(key))
            "content" -> decodeBytes(readContent(uri, key))
            else -> decodeFile(uri)
        }
        Log.i(TAG, "loadAndCache 成功 ${bitmap.width}x${bitmap.height}")
        cachedKey = key
        cachedBitmap = bitmap
        return bitmap
    }

    /**
     * 通过 ContentResolver 读取图片字节
     * @param uri - content 协议地址
     * @param key - 缓存键，仅用于错误信息
     * @returns 图片字节
     */
    private fun readContent(uri: Uri, key: String): ByteArray =
        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IOException("无法读取封面 $key")

    /**
     * 下载远程封面
     * @param url - 图片地址
     * @returns 图片字节
     */
    private fun download(url: String): ByteArray =
        client.newCall(Request.Builder().url(url).build()).execute().use { response ->
            if (!response.isSuccessful) throw IOException("封面下载失败 ${response.code} $url")
            response.body?.bytes() ?: throw IOException("封面响应为空 $url")
        }

    /**
     * 解码字节数组并按上限降采样
     * @param data - 图片字节
     * @returns 位图
     */
    private fun decodeBytes(data: ByteArray): Bitmap {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSizeOf(bounds) }
        Log.i(
            TAG,
            "decodeBytes bounds=${bounds.outWidth}x${bounds.outHeight} sample=${options.inSampleSize}",
        )
        return BitmapFactory.decodeByteArray(data, 0, data.size, options)
            ?: throw IOException("封面数据无法解码")
    }

    /**
     * 解码本地文件并按上限降采样
     * @param uri - file 协议地址
     * @returns 位图
     */
    private fun decodeFile(uri: Uri): Bitmap {
        val path = uri.path ?: throw IOException("无法读取封面 $uri")
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, bounds)
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSizeOf(bounds) }
        return BitmapFactory.decodeFile(path, options) ?: throw IOException("封面文件无法解码 $path")
    }

    /**
     * 计算降采样比例
     *
     * 通知栏大图只需要几百像素，整张解码原图会白白占用堆内存
     * @param bounds - 只读尺寸的解码结果
     * @returns 2 的幂次采样比例
     */
    private fun sampleSizeOf(bounds: BitmapFactory.Options): Int {
        var sample = 1
        var size = max(bounds.outWidth, bounds.outHeight)
        while (size > MAX_ARTWORK_SIZE) {
            size /= 2
            sample *= 2
        }
        return sample
    }

    private companion object {
        /** 通知栏封面加载日志标签，便于 logcat 观察加载路径 */
        private const val TAG = "MediaNtfLoader"

        /** 通知栏封面解码上限，单位像素 */
        private const val MAX_ARTWORK_SIZE = 512
    }
}

/**
 * 原生播放插件
 *
 * 暴露给 WebView 的方法与 `src/platform/android/plugins/player.ts` 中的契约一一对应，
 * 播放实体在 [SplayerPlaybackService] 里，插件只做参数校验与事件转发
 */
@CapacitorPlugin(name = "SplayerPlayer")
class SplayerPlayerPlugin : Plugin() {
    companion object {
        /** 封面缓存目录名，位于应用缓存根下 */
        private const val COVER_DIR = "covers"

        /** 封面缓存上限，超出后按修改时间清理最旧的文件 */
        private const val MAX_COVER_FILES = 400

        /** 封面缓存文件名长度，取摘要前缀即可避免碰撞 */
        private const val COVER_HASH_LENGTH = 32

        /** 服务绑定等待上限，超时后拒绝排队命令，避免渲染层 Promise 永远悬空 */
        private const val SERVICE_BIND_TIMEOUT_MS = 3_000L

        /** 通知权限请求码，结果由系统回填，插件不处理回调 */
        private const val REQUEST_POST_NOTIFICATIONS = 2001
    }

    /**
     * 排队等待播放服务的命令
     * @param call - 对应的渲染层调用，失败时需要 reject
     * @param block - 服务就绪后执行的操作
     */
    private class PendingCommand(
        val call: PluginCall,
        val block: (SplayerPlaybackService) -> Unit
    )

    /** 是否已绑定播放服务 */
    private val bound = AtomicBoolean(false)

    /** 是否已发起过通知权限请求，避免每次播放都弹窗 */
    private var notificationPermissionAsked = false

    /** 服务未就绪时排队的命令 */
    private val pending = ArrayDeque<PendingCommand>()

    /** 主线程句柄，Capacitor 要求回调在主线程完成 */
    private val mainHandler = Handler(Looper.getMainLooper())

    /** 播放服务连接 */
    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            flushPending()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            bound.set(false)
        }

        /** Media3 在 intent 缺少 SERVICE_INTERFACE 时返回空 binder，此时只能按失败处理 */
        override fun onNullBinding(name: ComponentName?) {
            bound.set(false)
            if (SplayerPlayerBridge.service != null) {
                flushPending()
                return
            }
            failPending("播放服务绑定失败")
        }
    }

    override fun load() {
        SplayerPlayerBridge.sink = object : SplayerPlayerBridge.Sink {
            override fun emit(event: String, payload: JSObject) {
                mainHandler.post { forwardToWeb(event, payload) }
            }
        }
    }

    /**
     * 把原生事件转发给 WebView
     * @param event - 事件名
     * @param payload - 事件负载
     */
    private fun forwardToWeb(event: String, payload: JSObject) {
        notifyListeners(event, payload)
    }

    override fun handleOnDestroy() {
        SplayerPlayerBridge.sink = null
        failPending("播放服务已销毁")
        if (bound.getAndSet(false)) {
            runCatching { context.unbindService(connection) }
        }
        super.handleOnDestroy()
    }

    /**
     * 载入音源
     *
     * 原生侧只负责把 URL 交给 ExoPlayer，远程鉴权头随请求下发，
     * `streaming://` 之类的占位地址已由渲染层解析成最终地址
     */
    @PluginMethod
    fun load(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) {
            call.reject("缺少音源地址")
            return
        }
        val token = call.getString("token") ?: ""
        val autoPlay = call.getBoolean("autoPlay", true) ?: true
        val headers = readHeaders(call)
        ensureNotificationPermission()
        withService(call) { service ->
            service.prepare(
                url = url,
                headers = headers,
                token = token,
                autoPlay = autoPlay,
                onReady = { payload -> call.resolve(payload) },
                onFailed = { message -> call.reject(message) },
            )
        }
    }

    /** 开始播放 */
    @PluginMethod
    fun play(call: PluginCall) {
        ensureNotificationPermission()
        withService(call) { service ->
            service.play()
            call.resolve()
        }
    }

    /** 暂停播放 */
    @PluginMethod
    fun pause(call: PluginCall) {
        withService(call) { service ->
            service.pause()
            call.resolve()
        }
    }

    /** 停止播放 */
    @PluginMethod
    fun stop(call: PluginCall) {
        withService(call) { service ->
            service.stop()
            call.resolve()
        }
    }

    /** 跳转到指定毫秒位置 */
    @PluginMethod
    fun seek(call: PluginCall) {
        val position = call.getDouble("position") ?: 0.0
        withService(call) { service ->
            service.seekTo(position.toLong())
            call.resolve()
        }
    }

    /** 设置音量 */
    @PluginMethod
    fun setVolume(call: PluginCall) {
        val volume = call.getFloat("volume") ?: 1f
        withService(call) { service ->
            service.setVolume(volume)
            call.resolve()
        }
    }

    /** 设置播放速度 */
    @PluginMethod
    fun setSpeed(call: PluginCall) {
        val speed = call.getFloat("speed") ?: 1f
        withService(call) { service ->
            service.setSpeed(speed)
            call.resolve()
        }
    }

    /** 读取当前状态 */
    @PluginMethod
    fun getStatus(call: PluginCall) {
        val service = SplayerPlayerBridge.service
        if (service == null) {
            call.resolve(idleStatus())
            return
        }
        mainHandler.post { call.resolve(service.statusSnapshot()) }
    }

    /** 开关频谱推送 */
    @PluginMethod
    fun setFftEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        withService(call) { service ->
            service.setFftEnabled(enabled)
            call.resolve()
        }
    }

    /** 整组下发均衡器设置 */
    @PluginMethod
    fun setEqualizer(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        val preamp = call.getFloat("preamp") ?: 0f
        val bands = readBands(call)
        withService(call) { service ->
            service.applyEqualizer(enabled, bands, preamp)
            call.resolve()
        }
    }

    /** 更新通知栏与锁屏信息 */
    @PluginMethod
    fun updateNowPlaying(call: PluginCall) {
        val duration = call.getDouble("duration") ?: 0.0
        val liked = call.getBoolean("liked", false) ?: false
        val builder = MediaMetadata.Builder()
            .setTitle(call.getString("title"))
            .setArtist(call.getString("artist"))
            .setAlbumTitle(call.getString("album"))
            .setDurationMs(if (duration > 0) duration.toLong() else null)
            .setIsBrowsable(false)
            .setIsPlayable(true)
        // 本地曲目用抽好的封面文件；在线曲目的封面是 Capacitor 的本地缓存地址或远程地址
        val coverPath = call.getString("coverPath")?.takeIf { it.isNotBlank() }
        val coverUrl = call.getString("coverUrl")?.takeIf { it.isNotBlank() }
        val artwork = when {
            coverPath != null -> Uri.fromFile(File(coverPath))
            coverUrl == null -> null
            coverUrl.startsWith("http") -> Uri.parse(coverUrl)
            else -> resolveCompatUri(coverUrl)
        }
        Log.i("MediaNtfArtwork", "artwork=$artwork coverPath=$coverPath coverUrl=$coverUrl")
        if (artwork != null) runCatching { builder.setArtworkUri(artwork) }
        withService(call) { service ->
            service.applyNowPlaying(builder.build(), liked)
            call.resolve()
        }
    }

    /**
     * 更新通知栏歌词
     *
     * 渲染层按行推送，原生侧只做文本比较与合并刷新，不复用媒体项替换，
     * 因此不会打断播放进度或让通知闪烁
     * @param call - line 为当前歌词行，next 为下一条歌词，asTitle 表示歌词当标题，可都为空串
     */
    @PluginMethod
    fun setNotificationLyric(call: PluginCall) {
        val line = call.getString("line").orEmpty()
        val next = call.getString("next").orEmpty()
        val asTitle = call.getBoolean("asTitle", false) == true
        withService(call) { service ->
            service.updateNotificationLyric(line, next, asTitle)
            call.resolve()
        }
    }

    /**
     * 提取内嵌元数据与封面
     *
     * 只为本地文件调用：远程地址需要整段探测，代价过高，交给流媒体分区处理
     */
    @PluginMethod
    fun extractMetadata(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) {
            call.reject("缺少音源地址")
            return
        }
        val headers = readHeaders(call)
        Thread {
            val payload = runCatching { readMetadata(url, headers) }.getOrElse { error ->
                mainHandler.post { call.reject(error.message ?: "元数据提取失败") }
                return@Thread
            }
            mainHandler.post { call.resolve(payload) }
        }.start()
    }

    /**
     * 等待服务就绪后执行命令
     * @param call - 当前调用，服务未启动时先绑定
     * @param block - 服务就绪后执行的操作
     */
    private fun withService(call: PluginCall, block: (SplayerPlaybackService) -> Unit) {
        val service = SplayerPlayerBridge.service
        if (service != null) {
            mainHandler.post { block(service) }
            return
        }
        pending.addLast(PendingCommand(call, block))
        if (!ensureBound()) {
            failPending("播放服务不可用")
            return
        }
        mainHandler.removeCallbacks(bindWatchdog)
        mainHandler.postDelayed(bindWatchdog, SERVICE_BIND_TIMEOUT_MS)
    }

    /** 绑定迟迟不回调时兜底，防止渲染层 Promise 悬空 */
    private val bindWatchdog = Runnable {
        if (SplayerPlayerBridge.service == null) {
            bound.set(false)
            failPending("播放服务绑定超时")
        }
    }

    /**
     * 首次播放时申请通知权限
     *
     * Android 13 起没有 POST_NOTIFICATIONS 时媒体通知会被静默丢弃，歌曲照常播但没有通知栏控制，
     * 所以放在第一次播放前请求，且整个进程只弹一次
     */
    private fun ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (notificationPermissionAsked) return
        val host = activity ?: return
        val granted = host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) return
        notificationPermissionAsked = true
        runCatching {
            host.requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_POST_NOTIFICATIONS,
            )
        }
    }

    /**
     * 绑定播放服务，重复调用无副作用
     *
     * Media3 的 MediaSessionService 只对带 SERVICE_INTERFACE action 的 intent 返回 binder
     * @returns 绑定成功或已在绑定中时为 true
     */
    private fun ensureBound(): Boolean {
        if (!bound.compareAndSet(false, true)) return true
        val intent = Intent(context, SplayerPlaybackService::class.java)
            .setAction(MediaSessionService.SERVICE_INTERFACE)
        val ok = runCatching {
            context.bindService(intent, connection, Context.BIND_AUTO_CREATE)
        }.getOrDefault(false)
        if (!ok) {
            bound.set(false)
        }
        return ok
    }

    /** 服务就绪后按顺序执行排队命令 */
    private fun flushPending() {
        val service = SplayerPlayerBridge.service ?: return
        mainHandler.removeCallbacks(bindWatchdog)
        val queued = pending.toList()
        pending.clear()
        mainHandler.post {
            queued.forEach { command -> runCatching { command.block(service) } }
        }
    }

    /**
     * 以失败结束所有排队命令
     * @param message - 回传给渲染层的错误文案
     */
    private fun failPending(message: String) {
        mainHandler.removeCallbacks(bindWatchdog)
        val queued = pending.toList()
        pending.clear()
        mainHandler.post {
            queued.forEach { command -> command.call.reject(message) }
        }
    }

    /**
     * 读取鉴权头
     * @param call - 当前调用
     * @returns 请求头键值对，缺省为空
     */
    private fun readHeaders(call: PluginCall): Map<String, String> {
        val raw = call.getObject("headers") ?: return emptyMap()
        val result = LinkedHashMap<String, String>()
        val keys = raw.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val value = raw.getString(key) ?: continue
            result[key] = value
        }
        return result
    }

    /**
     * 读取频段增益
     * @param call - 当前调用
     * @returns 最多十段的增益，单位 dB
     */
    private fun readBands(call: PluginCall): FloatArray {
        val array = call.getArray("bands") ?: return FloatArray(0)
        val count = min(array.length(), 10)
        val bands = FloatArray(count)
        for (index in 0 until count) {
            bands[index] = array.optDouble(index, 0.0).toFloat()
        }
        return bands
    }

    /**
     * 空闲状态快照，服务尚未启动时使用
     * @returns 与 `NativePlayerStatus` 对应的对象
     */
    private fun idleStatus(): JSObject {
        val payload = JSObject()
        payload.put("state", "idle")
        payload.put("position", 0L)
        payload.put("duration", 0L)
        payload.put("volume", 1.0)
        payload.put("token", "")
        return payload
    }

    /**
     * 读取内嵌元数据与封面
     * @param url - 本地音源地址
     * @param headers - 远程地址的鉴权头，本地文件忽略
     * @returns 与 `NativeTrackMeta` 对应的对象
     */
    private fun readMetadata(url: String, headers: Map<String, String>): JSObject {
        val retriever = MediaMetadataRetriever()
        try {
            val uri = Uri.parse(url)
            val scheme = uri.scheme
            if (scheme == null || scheme == "file") {
                retriever.setDataSource(uri.path ?: url)
            } else if (scheme == "http" || scheme == "https") {
                retriever.setDataSource(url, headers)
            } else {
                retriever.setDataSource(context, uri)
            }

            val payload = JSObject()
            payload.put("title", readText(retriever, MediaMetadataRetriever.METADATA_KEY_TITLE))
            payload.put("artist", readText(retriever, MediaMetadataRetriever.METADATA_KEY_ARTIST))
            payload.put("album", readText(retriever, MediaMetadataRetriever.METADATA_KEY_ALBUM))
            payload.put("lyrics", EmbeddedLyrics.extract(context, uri))
            payload.put("duration", durationOf(retriever))
            payload.put("bitrate", readNumber(retriever, MediaMetadataRetriever.METADATA_KEY_BITRATE))
            payload.put("sampleRate", sampleRateOf(retriever))
            payload.put("bitDepth", bitDepthOf(retriever))
            payload.put("coverPath", writeCover(url, retriever.embeddedPicture))
            return payload
        } finally {
            retriever.release()
        }
    }

    /**
     * 读取一项文本元数据
     * @param retriever - 元数据读取器
     * @param key - 元数据键
     * @returns 元数据文本，缺失时为空串
     */
    private fun readText(retriever: MediaMetadataRetriever, key: Int): String =
        retriever.extractMetadata(key) ?: ""

    /**
     * 读取一项数值元数据
     * @param retriever - 元数据读取器
     * @param key - 元数据键
     * @returns 数值，缺失或非法时为 0
     */
    private fun readNumber(retriever: MediaMetadataRetriever, key: Int): Long =
        readText(retriever, key).toLongOrNull() ?: 0L

    /**
     * 读取时长
     * @param retriever - 元数据读取器
     * @returns 毫秒时长，读不到时为 0
     */
    private fun durationOf(retriever: MediaMetadataRetriever): Long =
        readNumber(retriever, MediaMetadataRetriever.METADATA_KEY_DURATION)

    /**
     * 读取采样率，Android 12 以下拿不到，用零表示未知
     * @param retriever - 元数据读取器
     * @returns 采样率，未知时为 0
     */
    private fun sampleRateOf(retriever: MediaMetadataRetriever): Long {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return 0L
        val raw = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_SAMPLERATE) ?: return 0L
        return raw.toLongOrNull() ?: 0L
    }

    /**
     * 读取位深，Android 12 以下拿不到，用零表示未知
     * @param retriever - 元数据读取器
     * @returns 位深，未知时为 0
     */
    private fun bitDepthOf(retriever: MediaMetadataRetriever): Long {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return 0L
        val raw = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITS_PER_SAMPLE) ?: return 0L
        return raw.toLongOrNull() ?: 0L
    }

    /**
     * 把内嵌封面写入缓存目录
     *
     * 文件名取音源地址的摘要前缀，同一首歌重复提取不会产生新文件；
     * 目录超过上限时删掉最旧的文件，避免缓存无界增长
     * @param source - 音源地址，作为摘要输入
     * @param picture - 内嵌图片字节
     * @returns 封面文件绝对路径，没有内嵌图片时为 null
     */
    private fun writeCover(source: String, picture: ByteArray?): String? {
        if (picture == null || picture.isEmpty()) return null
        val dir = File(context.cacheDir, COVER_DIR)
        if (!dir.exists() && !dir.mkdirs()) return null
        val digest = MessageDigest.getInstance("SHA-256").digest(source.toByteArray())
        val name = digest.joinToString("") { byte -> "%02x".format(byte) }.take(COVER_HASH_LENGTH)
        val target = File(dir, "$name.jpg")
        if (!target.exists()) {
            runCatching { FileOutputStream(target).use { stream -> stream.write(picture) } }
                .onFailure { return null }
            trimCovers(dir)
        }
        return target.absolutePath
    }

    /**
     * 清理超出上限的封面缓存
     * @param dir - 封面目录
     */
    private fun trimCovers(dir: File) {
        val files = dir.listFiles()?.sortedBy { it.lastModified() } ?: return
        if (files.size <= MAX_COVER_FILES) return
        files.take(files.size - MAX_COVER_FILES).forEach { file -> runCatching { file.delete() } }
    }
}

/**
 * 解析 WebView 侧传入的地址
 *
 * Capacitor 把本地文件包装成 `https://localhost/_capacitor_file_/...`，
 * 播放器与通知封面都无法经本地服务访问，需要还原成 file 或 content 协议；
 * 服务与插件都要用，故放在文件级
 * @param raw - 渲染层传入的地址
 * @returns 原生可直接打开的 Uri
 */
internal fun resolveCompatUri(raw: String): Uri {
    val filePrefix = "/_capacitor_file_"
    val contentPrefix = "/_capacitor_content_"
    return when {
        raw.contains(filePrefix) -> Uri.parse("file://" + raw.substringAfter(filePrefix))
        raw.contains(contentPrefix) -> Uri.parse(
            "content://" + Uri.decode(raw.substringAfter(contentPrefix)),
        )

        raw.startsWith("http") || raw.startsWith("file:") || raw.startsWith("content:") -> Uri.parse(raw)
        File(raw).isAbsolute -> Uri.fromFile(File(raw))
        else -> Uri.parse(raw)
    }
}
