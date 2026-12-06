// 探测页面全局对象与路由状态
// 用法：node .probe/it/probe-globals.mjs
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
const evaluate = (expression) =>
  new Promise((res) => {
    const id = ++seq;
    waiters.set(id, (msg) => res(msg.result?.result?.value ?? msg.result?.exceptionDetails?.text));
    ws.send(
      JSON.stringify({
        id,
        method: "Runtime.evaluate",
        params: { expression, returnByValue: true, awaitPromise: true },
      }),
    );
  });
console.log("url:", await evaluate("location.href"));
console.log("hash:", await evaluate("location.hash"));
console.log(
  "globals:",
  await evaluate(
    `Object.keys(window).filter((k) => /pinia|__|router|app/i.test(k)).slice(0, 20).join(',')`,
  ),
);
console.log(
  "body classes:",
  await evaluate(
    `[...document.body.children].map((el) => el.tagName + ':' + (el.className || '')).join(' | ').slice(0, 300)`,
  ),
);
console.log("buttons:", await evaluate("document.querySelectorAll('button').length"));
console.log("text sample:", await evaluate("document.body.innerText.slice(0, 200)"));
ws.close();
