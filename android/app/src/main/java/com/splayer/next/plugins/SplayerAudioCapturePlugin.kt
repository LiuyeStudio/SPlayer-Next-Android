package com.splayer.next.plugins

import android.Manifest
import android.app.Activity
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * 桌面音频采集插件
 *
 * 对外只负责能力查询、授权与启停；真正的 AudioPlaybackCapture 采集跑在
 * SplayerAudioCaptureService 里，pcm 与 state 事件经桥回投给渲染层
 */
@CapacitorPlugin(
    name = "SplayerAudioCapture",
    permissions = [
        Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO]),
    ],
)
class SplayerAudioCapturePlugin : Plugin() {
    /** 进行中的调用，授权、采集两段流程各自 resolve 它 */
    private var pending: PluginCall? = null

    /** 主线程 handler，采集事件从采集线程转回主线程再推给 WebView */
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun load() {
        SplayerAudioCaptureBridge.sink =
            object : SplayerAudioCaptureBridge.Sink {
                override fun emit(event: String, payload: JSObject) {
                    mainHandler.post { notifyListeners(event, payload) }
                }
            }
    }

    /**
     * 查询系统是否具备桌面音频采集能力
     * @param call - 调用参数
     */
    @PluginMethod
    fun isSupported(call: PluginCall) {
        call.resolve(JSObject().put("supported", isCaptureSupported()))
    }

    /**
     * 开始采集：先取录音权限，再弹录屏授权，最后把凭证交给前台服务
     * 采集时长由渲染层决定，原生只在服务里做了 30 秒兜底
     * @param call - 调用参数
     */
    @PluginMethod
    fun startCapture(call: PluginCall) {
        if (!isCaptureSupported()) {
            rejectStart(call, "unsupported", "系统版本不支持桌面音频采集")
            return
        }
        if (pending != null) {
            rejectStart(call, "capture-failed", "已有采集任务在运行")
            return
        }
        pending = call
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionsCallback")
            return
        }
        requestProjection()
    }

    /** 录音权限回调，授权后继续要录屏授权 */
    @PermissionCallback
    private fun microphonePermissionsCallback(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            rejectStart(call, "permission-denied", "需要录音权限才能采集桌面音频")
            return
        }
        requestProjection()
    }

    /** 弹系统录屏授权，结果交回 handleProjectionResult */
    private fun requestProjection() {
        val call = pending ?: return
        val manager = context.getSystemService(MediaProjectionManager::class.java)
        if (manager == null) {
            rejectStart(call, "unsupported", "系统不支持录屏授权")
            return
        }
        startActivityForResult(call, manager.createScreenCaptureIntent(), "handleProjectionResult")
    }

    /**
     * 录屏授权结果：拿到凭证后起前台服务采集
     * @param call - 原始调用
     * @param result - 授权结果
     */
    @ActivityCallback
    private fun handleProjectionResult(call: PluginCall, result: ActivityResult) {
        // 授权弹窗期间已被取消，结果直接丢弃
        if (pending !== call) return
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            // 用户拒绝投影与录音权限不足都归到同一码，渲染层据此提示
            rejectStart(call, "permission-denied", "用户拒绝了录屏授权")
            return
        }
        SplayerAudioCaptureService.start(context, result.resultCode, data)
        if (pending === call) pending = null
        call.resolve(JSObject().put("ok", true))
    }

    /**
     * 停止采集，收尾与停止事件由服务统一处理
     * @param call - 调用参数
     */
    @PluginMethod
    fun stopCapture(call: PluginCall) {
        // 授权还没回来就被取消时，先把挂起的启动调用结束掉
        val cancelled = pending
        pending = null
        SplayerAudioCaptureService.stop()
        cancelled?.reject("采集已取消", "capture-failed")
        call.resolve()
    }

    override fun handleOnDestroy() {
        SplayerAudioCaptureBridge.sink = null
        SplayerAudioCaptureService.stop()
    }

    /**
     * 失败返回：带稳定 code 供渲染层映射，并清掉进行中的调用
     * @param call - 原始调用
     * @param code - 稳定错误码，取值 unsupported / permission-denied / capture-failed
     * @param message - 诊断信息
     */
    private fun rejectStart(call: PluginCall, code: String, message: String) {
        if (pending === call) pending = null
        call.reject(message, code)
    }
}

/**
 * 当前系统版本是否支持播放声音采集
 * @returns Android 10（API 29）及以上为真
 */
internal fun isCaptureSupported(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
