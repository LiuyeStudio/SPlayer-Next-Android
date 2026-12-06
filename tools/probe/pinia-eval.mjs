// 通过 Vue 应用实例读取 Pinia 状态，并驱动全屏播放页
// 用法：node .probe/it/pinia-eval.mjs "<表达式>"
// 表达式中可用 pinia / store(id) / status / settings
const port = 9333;
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const WebSocket = (await import("ws")).default;
const ws = new WebSocket(page.webSocketDebuggerUrl, {
  perMessageDeflate: false,
  maxPayload: 8 * 1024 * 1024,
});
await new Promise((res, rej) => {
  ws.once("open", res);
  ws.once("error", rej);
});
let seq = 0;
const waiters = new Map();
ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  const waiter = waiters.get(msg.id);
  if (!waiter) return;
  waiters.delete(msg.id);
  waiter(msg);
});
const send = (method, params) =>
  new Promise((res) => {
    const id = ++seq;
    waiters.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
const body = process.argv.slice(2).join(" ") || "1";
const expression = `(async () => {
  const app = document.querySelector('#app')?.__vue_app__;
  const pinia = app?.config?.globalProperties?.$pinia;
  const store = (id) => pinia?._s?.get(id);
  const status = store('status');
  const settings = store('settings');
  return await (async () => { ${body} })();
})()`;
const resp = await send("Runtime.evaluate", {
  expression,
  returnByValue: true,
  awaitPromise: true,
});
if (resp.result?.exceptionDetails) {
  console.log(
    "EXCEPTION",
    resp.result.exceptionDetails.text,
    resp.result.exceptionDetails.exception?.description?.slice(0, 300),
  );
} else {
  console.log(JSON.stringify(resp.result?.result?.value, null, 2));
}
ws.close();
