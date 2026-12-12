package com.splayer.next.plugins

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * 系统级动作插件
 *
 * 主框架 WebView 没有开多窗口，外链一旦走 WebView 导航就会把 Vue 界面整页替换掉且无法返回，
 * 因此外链必须经由系统浏览器离开 App；选图同理，WebView 的 `<input type="file">` 只会拉起
 * 文件管理器，相册这类场景改由原生选择器承接
 */
@CapacitorPlugin(name = "SplayerSystem")
class SplayerSystemPlugin : Plugin() {
    companion object {
        /**
         * 交给系统处理 http(s) 链接
         *
         * 从 WebView 回调等非 Activity 上下文发起时任务栈为空，固定带 NEW_TASK 才能拉起外部应用
         * @param context - 发起跳转的上下文
         * @param url - 目标地址，仅接受 http 与 https
         * @returns 是否真的拉起了外部应用
         */
        @JvmStatic
        fun openExternalUrl(context: Context, url: String): Boolean {
            val uri = Uri.parse(url)
            val scheme = uri.scheme ?: return false
            if (scheme != "http" && scheme != "https") return false
            val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(context.packageManager) == null) return false
            return try {
                context.startActivity(intent)
                true
            } catch (_: ActivityNotFoundException) {
                false
            }
        }
    }

    /**
     * 打开外链
     * @param call - 参数 url 为 http(s) 地址，无返回值
     */
    @PluginMethod
    fun openExternal(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) {
            call.reject("缺少参数：url")
            return
        }
        if (openExternalUrl(context, url)) call.resolve() else call.reject("no activity")
    }

    /**
     * 拉起系统相册选择图片
     *
     * Android 13 起用系统照片选择器，低版本用相册 ACTION_PICK，两者都不需要存储权限，
     * 也不会把整机相册的其它文件暴露给 WebView
     * @param call - 选中时回传 `{base64, mimeType}`，用户取消时无返回
     */
    @PluginMethod
    fun pickImage(call: PluginCall) {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
        } else {
            Intent(Intent.ACTION_PICK, MediaStore.Images.Media.EXTERNAL_CONTENT_URI)
        }
        try {
            startActivityForResult(call, intent, "imagePicked")
        } catch (_: ActivityNotFoundException) {
            // 相册缺失时 launch 会同步抛出，这里必须结算调用，否则前面的 Promise 永远挂起
            call.reject("没有可用的相册应用", "NO_GALLERY")
        }
    }

    /**
     * 相册选择回调，只读字节不解码，避免大图 Bitmap 撑爆内存
     * @param call - 原始调用
     * @param result - 活动结果，取消时没有 uri
     */
    @ActivityCallback
    private fun imagePicked(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            // 取消时按契约返回 undefined，调用方用真值判断
            call.resolve()
            return
        }
        val resolver = getContext().contentResolver
        Thread {
            try {
                val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw IllegalStateException("无法读取所选图片")
                val mimeType = resolver.getType(uri) ?: "application/octet-stream"
                call.resolve(JSObject().apply {
                    put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
                    put("mimeType", mimeType)
                })
            } catch (error: Exception) {
                call.reject("读取图片失败: ${error.message}", "IMAGE_READ_FAILED")
            }
        }.start()
    }
}
