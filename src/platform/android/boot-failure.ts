/**
 * 显示启动失败界面
 *
 * Android 没有桌面端的原生错误弹窗，初始化异常若只写控制台，用户看到的
 * 就是永久停留的启动层；这里把原因直接画到 WebView 上便于反馈
 * @param message - 失败原因，通常是错误堆栈
 */
export const renderBootFailure = (message: string): void => {
  const existing = document.getElementById("boot-failure");
  if (existing) {
    const log = existing.querySelector("pre");
    if (log) log.textContent = `${log.textContent ?? ""}\n\n${message}`;
    return;
  }

  const container = document.createElement("div");
  container.id = "boot-failure";
  container.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:9999",
    "display:flex",
    "flex-direction:column",
    "gap:12px",
    "padding:24px 16px",
    "background:#0f1115",
    "color:#e6e6e6",
    "font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace",
  ].join(";");

  const title = document.createElement("strong");
  title.textContent = "启动失败";
  title.style.cssText = "font-size:15px;font-family:system-ui,sans-serif";

  const hint = document.createElement("span");
  hint.textContent = "下面的信息可以反馈给开发者；重新加载会再次尝试初始化";
  hint.style.cssText = "font-family:system-ui,sans-serif;opacity:.7";

  const log = document.createElement("pre");
  log.textContent = message;
  log.style.cssText =
    "flex:1;overflow:auto;white-space:pre-wrap;word-break:break-word;margin:0;padding:12px;background:#171a21;border-radius:8px";

  const reload = document.createElement("button");
  reload.textContent = "重新加载";
  reload.style.cssText = [
    "align-self:flex-start",
    "padding:8px 18px",
    "border-radius:8px",
    "border:1px solid rgba(255,255,255,.2)",
    "background:transparent",
    "color:inherit",
    "font-family:system-ui,sans-serif",
  ].join(";");
  reload.addEventListener("click", () => location.reload());

  container.append(title, hint, log, reload);
  document.body.append(container);
};
