package com.splayer.next.plugins

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * 系统级动作插件
 *
 * 主框架 WebView 没有开多窗口，外链一旦走 WebView 导航就会把 Vue 界面整页替换掉且无法返回，
 * 因此外链必须经由系统浏览器离开 App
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
}
