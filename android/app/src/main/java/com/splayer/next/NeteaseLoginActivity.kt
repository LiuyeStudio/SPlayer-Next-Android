package com.splayer.next

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView

/**
 * 网易云网页登录页
 *
 * 用独立 WebView 打开官方登录页，登录成功后从系统 CookieManager 取 MUSIC_U，
 * 通过 Activity 结果回传给原生插件，再由插件写入 OkHttp 的持久 cookie 罐，
 * 这样渲染层就用网页登录拿到的身份发请求，无需在应用内收集账号密码
 */
class NeteaseLoginActivity : Activity() {

    companion object {
        /** 登录页地址 */
        const val LOGIN_URL = "https://music.163.com/login?targetUrl=%2Fdiscover"

        /** cookie 作用域 */
        const val COOKIE_URL = "https://music.163.com"

        /** 登录态关键字 */
        private const val AUTH_COOKIE = "MUSIC_U="

        /** 风控令牌关键字 */
        private const val CSRF_COOKIE = "__csrf="

        /** 等待 __csrf 写入的最长时间 */
        private const val CSRF_WAIT_MS = 3_000L

        /** 轮询间隔 */
        private const val POLL_INTERVAL_MS = 700L

        /** 结果键 */
        const val EXTRA_RESULT_COOKIE = "cookie"
    }

    private var webView: WebView? = null

    private var progressBar: ProgressBar? = null

    private val handler = Handler(Looper.getMainLooper())

    private var finishedLogin = false

    /** 首次检测到 MUSIC_U 的时间，用于等待 __csrf 一起落地 */
    private var authSeenAt = 0L

    /** 轮询系统 cookie 判断是否登录成功 */
    private val cookiePoller = object : Runnable {
        override fun run() {
            val cookie = CookieManager.getInstance().getCookie(COOKIE_URL)
            if (cookie != null && cookie.contains(AUTH_COOKIE)) {
                if (authSeenAt == 0L) authSeenAt = System.currentTimeMillis()
                val hasCsrf = cookie.contains(CSRF_COOKIE)
                val waited = System.currentTimeMillis() - authSeenAt
                if (hasCsrf || waited >= CSRF_WAIT_MS) {
                    CookieManager.getInstance().flush()
                    finishWithCookie(cookie)
                    return
                }
            }
            handler.postDelayed(this, POLL_INTERVAL_MS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(buildContentView())
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        loadLoginPage()
    }

    /**
     * 清空系统 WebView 的 cookie 后再加载登录页
     *
     * 系统 CookieManager 与 OkHttp 的持久罐是两套存储，退出登录只清后者，
     * 残留的 MUSIC_U 会让登录页直接以旧账号身份进站并被轮询判为登录成功。
     * 轮询放到加载之后再启动，避免读到清理前的 cookie
     */
    private fun loadLoginPage() {
        val manager = CookieManager.getInstance()
        manager.removeAllCookies {
            manager.flush()
            webView?.loadUrl(LOGIN_URL)
            handler.postDelayed(cookiePoller, POLL_INTERVAL_MS)
        }
    }

    /**
     * 搭建登录页布局
     * @returns 根视图
     */
    private fun buildContentView(): ViewGroup {
        val root = FrameLayout(this)
        val web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = userAgentString.replace(" wv", "")
        }
        web.webViewClient = WebViewClient()
        web.setBackgroundColor(Color.WHITE)
        root.addView(
            web,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )

        val loading = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        root.addView(
            loading,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(2),
                Gravity.TOP,
            ),
        )

        val tip = TextView(this)
        tip.text = "登录完成后会自动返回"
        tip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        tip.gravity = Gravity.CENTER_HORIZONTAL
        tip.setTextColor(Color.parseColor("#8A8A8E"))
        root.addView(
            tip,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(28),
                Gravity.BOTTOM,
            ),
        )

        webView = web
        progressBar = loading
        return root
    }

    /**
     * 把 dp 换算成像素
     * @param value - dp 值
     * @returns 像素值
     */
    private fun dp(value: Int): Int = Math.round(value * resources.displayMetrics.density)

    /**
     * 登录态就绪，带着 cookie 结束页面
     * @param cookie - 系统 cookie 串
     */
    private fun finishWithCookie(cookie: String) {
        if (finishedLogin) return
        finishedLogin = true
        handler.removeCallbacksAndMessages(null)
        setResult(
            RESULT_OK,
            Intent().putExtra(EXTRA_RESULT_COOKIE, cookie),
        )
        finish()
    }

    override fun onBackPressed() {
        if (finishedLogin) {
            super.onBackPressed()
            return
        }
        finishedLogin = true
        handler.removeCallbacksAndMessages(null)
        setResult(RESULT_CANCELED)
        finish()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        webView?.let { web ->
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        webView = null
        progressBar = null
        super.onDestroy()
    }
}
