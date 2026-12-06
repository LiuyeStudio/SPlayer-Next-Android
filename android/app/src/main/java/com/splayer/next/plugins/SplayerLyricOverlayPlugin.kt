package com.splayer.next.plugins

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.splayer.next.overlay.LyricOverlayView
import com.splayer.next.overlay.OverlayLine
import com.splayer.next.overlay.OverlayStyle

/**
 * 桌面歌词浮窗插件
 *
 * 渲染层只负责把当前歌词、样式与播放锚点推下来，浮窗的全部绘制、计时、拖动与锁定
 * 都在原生侧完成，因此应用退到后台后歌词依然可以继续滚动
 */
@CapacitorPlugin(name = "SplayerLyricOverlay")
class SplayerLyricOverlayPlugin : Plugin() {
    /** 浮窗实例，惰性创建，隐藏后保留样式与位置 */
    private var overlay: LyricOverlayView? = null

    /** 上一次上报的悬浮窗权限状态，用于回到前台时判断是否变化 */
    private var permissionGranted = false

    /**
     * 判断是否已获得「显示在其他应用上层」权限
     * @param call - 当前调用，返回 boolean 型 granted
     */
    @PluginMethod
    fun hasPermission(call: PluginCall) {
        permissionGranted = Settings.canDrawOverlays(context)
        call.resolve(JSObject().put("granted", permissionGranted))
    }

    /**
     * 打开系统悬浮窗权限设置页
     *
     * 系统页不会回调结果，这里只返回当前状态，真正的结果由 `handleOnResume` 上报
     * @param call - 当前调用，返回 boolean 型 granted
     */
    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Settings.canDrawOverlays(context)) {
            permissionGranted = true
            call.resolve(JSObject().put("granted", true))
            return
        }
        val current = bridge.activity ?: run {
            call.reject("当前没有可用的页面")
            return
        }
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:" + context.packageName),
        )
        runCatching { current.startActivity(intent) }
            .onSuccess {
                permissionGranted = false
                call.resolve(JSObject().put("granted", false))
            }
            .onFailure { error ->
                call.reject("无法打开悬浮窗权限设置页：${error.message ?: error.javaClass.simpleName}")
            }
    }

    /**
     * 显示浮窗
     * @param call - 当前调用，返回 ok 与失败原因 error
     */
    @PluginMethod
    fun show(call: PluginCall) {
        bridge.executeOnMainThread {
            if (!Settings.canDrawOverlays(context)) {
                call.resolve(JSObject().put("ok", false).put("error", "overlay-permission"))
                return@executeOnMainThread
            }
            val added = ensureOverlay().show()
            if (!added) {
                call.resolve(JSObject().put("ok", false).put("error", "window-rejected"))
                return@executeOnMainThread
            }
            call.resolve(JSObject().put("ok", true))
        }
    }

    /**
     * 移除浮窗
     * @param call - 当前调用
     */
    @PluginMethod
    fun hide(call: PluginCall) {
        bridge.executeOnMainThread {
            overlay?.hide()
            call.resolve()
        }
    }

    /**
     * 查询浮窗是否正在显示
     * @param call - 当前调用，返回 boolean 型 showing
     */
    @PluginMethod
    fun isShowing(call: PluginCall) {
        bridge.executeOnMainThread {
            call.resolve(JSObject().put("showing", overlay?.isShowing == true))
        }
    }

    /**
     * 下发整首歌词
     * @param call - 当前调用，参数 lines 为歌词行数组，title 与 artist 用于无歌词占位
     */
    @PluginMethod
    fun setLines(call: PluginCall) {
        bridge.executeOnMainThread {
            val view = overlay ?: run {
                call.resolve()
                return@executeOnMainThread
            }
            val raw = call.getArray("lines")
            val parsed = mutableListOf<OverlayLine>()
            if (raw != null) {
                for (index in 0 until raw.length()) {
                    val item = raw.optJSONObject(index) ?: continue
                    val text = item.optString("text").trim()
                    if (text.isEmpty()) continue
                    parsed.add(
                        OverlayLine(
                            startTime = item.optLong("start", 0L),
                            endTime = item.optLong("end", 0L),
                            text = text,
                            translation = item.optString("translation").trim(),
                        ),
                    )
                }
            }
            view.updateLines(
                next = parsed.sortedBy { it.startTime },
                songTitle = call.getString("title").orEmpty(),
                songArtist = call.getString("artist").orEmpty(),
            )
            call.resolve()
        }
    }

    /**
     * 下发样式快照
     * @param call - 当前调用，参数与 `OverlayStyle` 字段同名
     */
    @PluginMethod
    fun setStyle(call: PluginCall) {
        bridge.executeOnMainThread {
            val view = overlay ?: run {
                call.resolve()
                return@executeOnMainThread
            }
            view.applyStyle(
                OverlayStyle(
                    fontSize = call.getFloat("fontSize") ?: 24f,
                    fontWeight = call.getInt("fontWeight") ?: 600,
                    playedColor = call.getString("playedColor").orEmpty(),
                    unplayedColor = call.getString("unplayedColor").orEmpty(),
                    strokeColor = call.getString("strokeColor").orEmpty(),
                    backgroundMask = call.getBoolean("backgroundMask", false) ?: false,
                    backgroundMaskColor = call.getString("backgroundMaskColor").orEmpty(),
                    doubleLine = call.getBoolean("doubleLine", true) ?: true,
                    showTranslation = call.getBoolean("showTranslation", true) ?: true,
                    align = call.getString("align").orEmpty(),
                    opacity = call.getFloat("opacity") ?: 1f,
                    wordByWord = call.getBoolean("wordByWord", true) ?: true,
                    locked = call.getBoolean("locked", false) ?: false,
                    labelLock = call.getString("labelLock").orEmpty(),
                    labelUnlock = call.getString("labelUnlock").orEmpty(),
                    labelClose = call.getString("labelClose").orEmpty(),
                ),
            )
            call.resolve()
        }
    }

    /**
     * 锚定播放进度，浮窗内部按播放速度自行插值
     * @param call - 当前调用，参数 position 毫秒、playing 与 speed
     */
    @PluginMethod
    fun setPlayback(call: PluginCall) {
        bridge.executeOnMainThread {
            val view = overlay ?: run {
                call.resolve()
                return@executeOnMainThread
            }
            view.updatePlayback(
                position = (call.getDouble("position") ?: 0.0).toLong(),
                playing = call.getBoolean("playing", false) ?: false,
                speed = call.getFloat("speed") ?: 1f,
            )
            call.resolve()
        }
    }

    override fun handleOnResume() {
        val granted = Settings.canDrawOverlays(context)
        if (granted != permissionGranted) {
            permissionGranted = granted
            notifyListeners("permissionChanged", JSObject().put("granted", granted))
        }
        super.handleOnResume()
    }

    override fun handleOnDestroy() {
        overlay?.release()
        super.handleOnDestroy()
    }

    /** 惰性创建浮窗，回调直接转成渲染层事件 */
    private fun ensureOverlay(): LyricOverlayView =
        overlay ?: LyricOverlayView(
            appContext = context.applicationContext,
            onLockToggled = { locked ->
                notifyListeners("lockChanged", JSObject().put("locked", locked))
            },
            onCloseTapped = {
                overlay?.hide()
                notifyListeners("closed", JSObject())
            },
        ).also { overlay = it }
}
