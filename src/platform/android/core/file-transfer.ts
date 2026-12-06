/** 对象 URL 回收延迟，过早回收会让部分 WebView 取消下载 */
const REVOKE_DELAY_MS = 10_000;

/** 选择器取消兜底检测延迟 */
const CANCEL_CHECK_DELAY_MS = 800;

/**
 * 触发 WebView 下载
 *
 * Android 侧没有主进程写文件的能力，统一用 `<a download>` + 对象 URL 交给
 * Chromium 的下载器，由系统下载目录承接
 * @param blob - 待保存内容
 * @param fileName - 建议文件名
 */
export const saveBlob = (blob: Blob, fileName: string): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
};

/**
 * 弹出系统文件选择器
 * @param accept - input 的 accept 值，例如 `image/*`、`application/json`
 * @returns 选中的文件，取消时为 null
 */
export const pickFile = (accept: string): Promise<File | null> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    document.body.appendChild(input);
    /** 是否已经给出结果，避免焦点兜底与 change 事件重复结算 */
    let settled = false;

    /** 结束选择并清理节点与监听 */
    const finish = (file: File | null): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onFocus);
      input.remove();
      resolve(file);
    };

    /**
     * WebView 里取消选择不会触发 change，焦点回到页面且未带文件时视为取消
     */
    function onFocus(): void {
      setTimeout(() => {
        if (!settled && !input.files?.length) finish(null);
      }, CANCEL_CHECK_DELAY_MS);
    }

    input.addEventListener("change", () => finish(input.files?.[0] ?? null), { once: true });
    window.addEventListener("focus", onFocus);
    input.click();
  });
