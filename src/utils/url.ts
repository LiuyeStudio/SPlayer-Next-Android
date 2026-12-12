/**
 * 判断是否为真实外链（http/https）
 * @param url 链接地址
 * @returns 是否为真实外链
 */
export const isExternalUrl = (url?: string | null): url is string =>
  !!url && /^https?:\/\//i.test(url);

/** 平台垫片可能暴露的原生外链能力，桌面端 preload 不提供 */
type NativeExternalOpener = (url: string) => Promise<void>;

/**
 * 取平台垫片注入的原生外链能力
 *
 * 桌面端 `window.api.system` 是 preload 暴露的固定形状，没有该字段，因此必须运行时探测
 * @returns 原生打开方法，没有时返回 undefined
 */
const getNativeOpener = (): NativeExternalOpener | undefined => {
  const system = window.api?.system as unknown as
    { openExternal?: NativeExternalOpener } | undefined;
  return typeof system?.openExternal === "function" ? system.openExternal : undefined;
};

/**
 * 打开外链
 *
 * Android 上 WebView 未开多窗口，`window.open` 会在同一个 WebView 里整页加载外链，
 * 因此优先交给系统浏览器，只有垫片不可用时才退回旧路径
 * @param url 链接地址
 */
export const openExternal = (url?: string | null): void => {
  if (!isExternalUrl(url)) return;
  const nativeOpener = getNativeOpener();
  if (!nativeOpener) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  void nativeOpener(url).catch((error: unknown) => {
    console.warn("[android] 原生打开外链失败，回退 window.open", error);
    window.open(url, "_blank", "noopener,noreferrer");
  });
};
