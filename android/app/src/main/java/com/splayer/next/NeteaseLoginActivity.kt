package com.splayer.next

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

/**
 * 网易云网页登录页
 *
 * 用独立 WebView 打开官方登录页，登录成功后从系统 CookieManager 取 MUSIC_U，
 * 通过 Activity 结果回传给原生插件，再由插件写入 OkHttp 的持久 cookie 罐，
 * 这样渲染层就用网页登录拿到的身份发请求，无需在应用内收集账号密码
 */
class NeteaseLoginActivity : Activity() {

    companion object {
        /** 日志标记，便于 adb logcat -s NeteaseLogin 观察跳转 */
        private const val TAG = "NeteaseLogin"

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

        /**
         * QQ 系 App 的自定义 scheme
         *
         * 网页版 QQ 登录落到 QQ 互联的登录页后，用这些 scheme 拉起手机 QQ / TIM 完成授权，
         * WebView 自己无法处理，必须交给系统
         */
        private val QQ_SCHEMES = setOf(
            "mqqapi",
            "mqqopensdkapi",
            "mqqopensdk",
            "mqq",
            "wtloginmqq",
            "wtloginmqq2",
            "qqlogin",
            "tim",
        )

        /** 注入脚本注册的桥名，只用把登录页的点击反馈转成原生提示 */
        private const val JS_BRIDGE = "SplayerLoginFeedback"

        /** 条款未勾选时的提示，与页面自身文案保持一致 */
        private const val TERMS_HINT = "请先勾选同意《服务条款》《隐私政策》《儿童隐私政策》"

        /** 点了 QQ 入口却没有任何导航时的提示 */
        private const val QQ_TIMEOUT_HINT = "QQ 登录未完成，可能是网络或人机验证失败，请重试"

        /** 点了 QQ 入口后等待导航发生的时长 */
        private const val QQ_NAV_TIMEOUT_MS = 2_500L

        /**
         * 登录页反馈脚本
         *
         * 网易云的 QQ 入口是纯 JS 跳转（/api/sns/authorize），条款未勾选或极验拿不到 token 时
         * 页面静默失败、用户看不到任何反应，这里把点击结果回传给原生补上提示。
         * 入口与勾选框都靠文本/结构特征匹配，页面改版后会失效；失效时脚本不绑定任何监听、
         * 原生也不弹提示，页面功能不受影响（不做自动勾选，同意条款是用户的行为）
         */
        private const val QQ_PROBE_JS = """
            (function () {
                try {
                    if (window.__splayerLoginProbe) return;
                    window.__splayerLoginProbe = true;
                    var bridge = window.SplayerLoginFeedback;
                    if (!bridge) return;
                    function shown(el) {
                        return !!el && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0);
                    }
                    function boxes() {
                        return document.querySelectorAll('input[type=checkbox]');
                    }
                    function qqEntry() {
                        var nodes = document.querySelectorAll('a,button,div,span,p,li');
                        for (var i = 0; i < nodes.length; i++) {
                            var el = nodes[i];
                            if (!shown(el)) continue;
                            if ((el.textContent || '').replace(/\s/g, '') === 'QQ登录') return el;
                        }
                        var alt = document.querySelector('[class*=qq],[class*=QQ],[id*=qq],[id*=QQ]');
                        return shown(alt) ? alt : null;
                    }
                    function termsAccepted() {
                        var list = boxes();
                        if (!list.length) return true;
                        for (var i = 0; i < list.length; i++) if (list[i].checked) return true;
                        return false;
                    }
                    window.__splayerHighlightTerms = function () {
                        try {
                            var list = boxes();
                            var target = null;
                            for (var i = 0; i < list.length; i++) {
                                if (shown(list[i])) { target = list[i]; break; }
                            }
                            if (!target) {
                                var spans = document.querySelectorAll('span,div,p,label');
                                for (var j = 0; j < spans.length; j++) {
                                    if ((spans[j].textContent || '').indexOf('服务条款') >= 0 && shown(spans[j])) {
                                        target = spans[j];
                                        break;
                                    }
                                }
                            }
                            if (!target) return false;
                            var box = target.closest('label,div,p,li') || target;
                            if (box.scrollIntoView) box.scrollIntoView({ block: 'center' });
                            var prev = box.style.outline;
                            box.style.outline = '2px solid #ff5a5f';
                            setTimeout(function () { box.style.outline = prev; }, 1600);
                            return true;
                        } catch (e) {
                            return false;
                        }
                    };
                    document.addEventListener('click', function (ev) {
                        try {
                            var entry = qqEntry();
                            if (!entry) return;
                            var node = ev.target;
                            while (node && node !== document) {
                                if (node === entry) break;
                                node = node.parentNode;
                            }
                            if (node !== entry) return;
                            bridge.onQqTap(termsAccepted());
                        } catch (e) {}
                    }, true);
                } catch (e) {}
            })();
        """
    }

    private var webView: WebView? = null

    private var progressBar: ProgressBar? = null

    private val handler = Handler(Looper.getMainLooper())

    private var finishedLogin = false

    /** 轮询是否已启动，用于从 QQ 回到页面后重新计时而不是重复挂载 */
    private var pollerArmed = false

    /** 首次检测到 MUSIC_U 的时间，用于等待 __csrf 一起落地 */
    private var authSeenAt = 0L

    /** 等待 QQ 入口产生导航的看门狗 */
    private var pendingQqCheck: Runnable? = null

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
     * 从 QQ 返回后重新计时轮询
     *
     * 轮询只在登录完成或页面销毁时才移除，这里重挂一次是为了让判定间隔从回到页面的时刻重新算，
     * pollerArmed 保证首次进入时不会抢在清 cookie 之前读旧登录态
     */
    override fun onResume() {
        super.onResume()
        if (!pollerArmed || finishedLogin) return
        handler.removeCallbacks(cookiePoller)
        handler.postDelayed(cookiePoller, POLL_INTERVAL_MS)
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
            pollerArmed = true
            handler.postDelayed(cookiePoller, POLL_INTERVAL_MS)
        }
    }

    /**
     * 登录页的导航拦截
     *
     * http/https 一律放行给 WebView：网易云的 QQ 登录是网页链路
     * （/api/sns/authorize → graph.qq.com → QQ 互联登录页），回跳也要留在页面里等轮询取 cookie
     * @returns 是否需要由本方法接管这次跳转
     */
    private fun loginClient(): WebViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            val scheme = uri.scheme?.lowercase() ?: return false
            // 极验等人机验证会在子帧里加载，只有主帧离开登录页才算 QQ 登录有了响应
            if (request.isForMainFrame) cancelWatchdog()
            if (scheme == "http" || scheme == "https") {
                if (request.isForMainFrame) Log.i(TAG, "页面导航：$uri")
                return false
            }
            Log.i(TAG, "拦截自定义 scheme：$uri")
            cancelWatchdog()
            if (openExternalApp(uri)) return true
            showMissingAppHint(scheme)
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            cancelWatchdog()
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (!isLoginPage(url)) return
            view.evaluateJavascript(QQ_PROBE_JS, null)
        }
    }

    /**
     * 判断是否为网易云登录页
     * @param url - 当前页面地址
     * @returns 是否注入登录页反馈脚本
     */
    private fun isLoginPage(url: String): Boolean {
        return url.contains("music.163.com") && url.contains("login")
    }

    /**
     * 启动看门狗，等待 QQ 入口真的把页面带走
     *
     * 条款未勾选或极验失败时页面不报错也不跳转，只有这个超时能给用户一个可见结果
     */
    private fun armWatchdog() {
        cancelWatchdog()
        val task = Runnable {
            pendingQqCheck = null
            if (finishedLogin) return@Runnable
            Toast.makeText(this@NeteaseLoginActivity, QQ_TIMEOUT_HINT, Toast.LENGTH_SHORT).show()
        }
        pendingQqCheck = task
        handler.postDelayed(task, QQ_NAV_TIMEOUT_MS)
    }

    /** 取消尚未触发的看门狗 */
    private fun cancelWatchdog() {
        pendingQqCheck?.let { handler.removeCallbacks(it) }
        pendingQqCheck = null
    }

    /**
     * 登录页反馈桥
     *
     * 只用于把页面上的 QQ 登录点击结果转成原生提示，不读取、不上报任何页面数据
     */
    private inner class LoginBridge {
        /**
         * 页面上的 QQ 入口被点击
         * @param termsAccepted - 页面反馈的条款勾选状态
         */
        @JavascriptInterface
        fun onQqTap(termsAccepted: Boolean) {
            runOnUiThread {
                if (finishedLogin) return@runOnUiThread
                if (termsAccepted) {
                    armWatchdog()
                    return@runOnUiThread
                }
                Toast.makeText(this@NeteaseLoginActivity, TERMS_HINT, Toast.LENGTH_SHORT).show()
                webView?.evaluateJavascript("window.__splayerHighlightTerms&&window.__splayerHighlightTerms()", null)
                cancelWatchdog()
            }
        }
    }

    /**
     * 把弹窗交回主 WebView 加载
     *
     * 未开启多窗口支持时 window.open 会被直接丢弃，点了没有任何反应；第三方登录页可能用弹窗发起授权。
     * 复用同一个 WebView 是为了让弹窗里的 cookie 仍落在同一个 CookieManager，轮询逻辑不受影响
     * @returns 是否已接管弹窗
     */
    private fun popupChromeClient(): WebChromeClient = object : WebChromeClient() {
        override fun onCreateWindow(
            view: WebView,
            isDialog: Boolean,
            isUserGesture: Boolean,
            resultMsg: Message,
        ): Boolean {
            val target = webView ?: return false
            val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
            transport.webView = target
            resultMsg.sendToTarget()
            return true
        }
    }

    /**
     * 交给系统拉起自定义 scheme 对应的 App
     * @param uri - 页面请求打开的非 http(s) 链接
     * @returns 是否成功发出启动请求
     */
    private fun openExternalApp(uri: Uri): Boolean {
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
    }

    /**
     * 提示没有能处理该链接的 App
     * @param scheme - 被拦截链接的 scheme
     */
    private fun showMissingAppHint(scheme: String) {
        val text = if (scheme in QQ_SCHEMES) "未安装 QQ，无法使用 QQ 登录" else "未安装可打开该链接的应用"
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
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
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
        }
        web.webViewClient = loginClient()
        web.webChromeClient = popupChromeClient()
        web.addJavascriptInterface(LoginBridge(), JS_BRIDGE)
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
