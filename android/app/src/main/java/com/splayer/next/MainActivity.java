package com.splayer.next;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.splayer.next.plugins.SplayerHttpPlugin;
import com.splayer.next.plugins.SplayerLibraryPlugin;
import com.splayer.next.plugins.SplayerLyricOverlayPlugin;
import com.splayer.next.plugins.SplayerPlayerPlugin;
import com.splayer.next.plugins.SplayerStorePlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 插件必须在 super.onCreate 之前注册，Capacitor 才会在桥初始化时加载
        registerPlugin(SplayerStorePlugin.class);
        registerPlugin(SplayerHttpPlugin.class);
        registerPlugin(SplayerPlayerPlugin.class);
        registerPlugin(SplayerLibraryPlugin.class);
        registerPlugin(SplayerLyricOverlayPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        observeSystemBarInsets();
        applyFixedTextZoom();
    }

    /**
     * 固定 WebView 字体缩放
     * 说明：系统字体放大后 WebView 会把文字整体放大，固定行高与按钮会被撑破并换行，这里锁定为 100%
     */
    private void applyFixedTextZoom() {
        WebView webView = this.bridge != null ? this.bridge.getWebView() : null;
        if (webView == null) {
            return;
        }
        webView.getSettings().setTextZoom(100);
    }

    @Override
    public void onResume() {
        super.onResume();
        // 页面可能重新加载过，回到前台时重新下发一次安全区
        WebView webView = this.bridge != null ? this.bridge.getWebView() : null;
        if (webView != null) {
            webView.post(() -> pushInsetVars(webView));
        }
    }

    /**
     * 监听系统栏尺寸并换算成 CSS 变量下发给页面
     * 说明：Android WebView 的 env(safe-area-inset-*) 多数机型恒为 0，
     * 只靠 CSS 会让内容顶到状态栏下，因此把真实插入值写成 --safe-top / --safe-bottom
     */
    private void observeSystemBarInsets() {
        View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            WebView webView = this.bridge != null ? this.bridge.getWebView() : null;
            if (webView != null) {
                webView.post(() -> applyInsetVars(webView, bars));
            }
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(root);
    }

    /**
     * 把插入值写入 WebView 的 CSS 变量
     * @param webView - 承载页面的 WebView
     * @param bars - 系统栏与刘海插入值（单位 px）
     */
    private void applyInsetVars(WebView webView, Insets bars) {
        Insets resolved =
            bars.top == 0 && bars.bottom == 0 ? fallbackBarInsets() : bars;
        float density = getResources().getDisplayMetrics().density;
        int top = Math.round(resolved.top / density);
        int bottom = Math.round(resolved.bottom / density);
        String js = "document.documentElement.style.setProperty('--safe-top','" + top + "px');"
            + "document.documentElement.style.setProperty('--safe-bottom','" + bottom + "px');";
        webView.evaluateJavascript(js, null);
    }

    /** 页面重新加载后用当前记录的插入值再下发一次 */
    private void pushInsetVars(WebView webView) {
        View root = getWindow().getDecorView();
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(root);
        Insets bars = null;
        if (insets != null) {
            bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        }
        if (bars == null || (bars.top == 0 && bars.bottom == 0)) {
            bars = fallbackBarInsets();
        }
        applyInsetVars(webView, bars);
    }

    /**
     * 系统栏兜底尺寸
     * 说明：个别机型在首帧拿不到 root insets，此时按系统资源推算，避免安全区恒为 0
     * @returns 系统栏与导航栏高度（单位 px）
     */
    private Insets fallbackBarInsets() {
        int statusId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        int navId = getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        int top = statusId > 0 ? getResources().getDimensionPixelSize(statusId) : 0;
        int bottom = navId > 0 ? getResources().getDimensionPixelSize(navId) : 0;
        return Insets.of(0, top, 0, bottom);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // 状态栏可见性变化后重新下发，避免安全区停在旧值
        WebView webView = this.bridge != null ? this.bridge.getWebView() : null;
        if (hasFocus && webView != null) {
            webView.post(() -> pushInsetVars(webView));
        }
    }

    @Override
    public void onBackPressed() {
        // 返回键交给渲染层处理：依次关闭弹层、收起全屏播放、回退路由，最后退出应用
        if (this.bridge == null || this.bridge.getWebView() == null) {
            super.onBackPressed();
            return;
        }
        this.bridge.triggerWindowJSEvent("splayerBack");
    }
}
