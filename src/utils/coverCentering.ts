/**
 * 自动居中封面是否生效
 *
 * 只认「确定没有歌词」：歌词还在加载时不能判定为空，否则歌词回来会先居中再跳回去，
 * 切歌瞬间也会闪一下；手机播放页与桌面经典布局共用这条规则，避免两处判定走偏
 * @param autoCenterCover - 设置里的自动居中开关
 * @param hasLyric - 当前曲目是否已有可展示的歌词行
 * @param lyricLoading - 歌词是否仍在加载
 * @returns 是否居中封面并收起歌词区域
 */
export const shouldCenterCover = (
  autoCenterCover: boolean,
  hasLyric: boolean,
  lyricLoading: boolean,
): boolean => autoCenterCover && !hasLyric && !lyricLoading;
