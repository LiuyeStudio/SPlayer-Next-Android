// 读取全屏播放页状态与控制栏结构
// 用法：node .probe/it/player-dom.mjs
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
const evaluate = async (expression) => {
  const resp = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (resp.result?.exceptionDetails) return { exception: resp.result.exceptionDetails.text };
  return resp.result?.result?.value;
};
const info = await evaluate(`(() => {
  const expanded = pinia?.state?.value?.status?.isPlayerExpanded;
  const hasFull = !!document.querySelector('[data-mobile-controls]');
  const root = document.querySelector('.fp-mobile, [data-full-player], [class*="player"]');
  return {
    expanded,
    hasFull,
    bodyChildren: [...document.body.children].map((el) => el.className || el.tagName).slice(0, 12),
    buttons: document.querySelectorAll('button').length,
  };
})()`);
console.log(JSON.stringify(info, null, 2));
ws.close();
