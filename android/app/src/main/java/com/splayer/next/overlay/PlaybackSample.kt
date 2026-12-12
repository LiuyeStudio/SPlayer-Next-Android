package com.splayer.next.overlay

/**
 * 播放服务上报的一次位置采样
 *
 * 渲染层的重锚在 WebView 退到后台后会被系统限流，浮窗改用这份采样自校准锚点
 * @param position - 播放位置，毫秒
 * @param playing - 是否正在播放
 * @param speed - 播放速度倍率
 */
data class PlaybackSample(
    val position: Long,
    val playing: Boolean,
    val speed: Float,
)
