// 测量移动端控制条：播放键是否居中、左右按钮分布
// 用法：node .probe/it/controls-measure.mjs
const port = 9333;
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.error("没有 page 目标");
  process.exit(1);
}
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
const expr = `(() => {
  const bar = document.querySelector('[data-mobile-controls]');
  if (!bar) return { error: 'no control bar' };
  const center = window.innerWidth / 2;
  const items = [...bar.querySelectorAll('button')].map((el) => {
    const r = el.getBoundingClientRect();
    return {
      label: el.getAttribute('aria-label') || el.getAttribute('title') || '',
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      cx: Math.round(r.x + r.width / 2),
    };
  });
  const play = items.reduce((best, it) => (it.w > best.w ? it : best), items[0]) || null;
  return {
    width: window.innerWidth,
    center,
    playCenter: play ? play.cx : null,
    offset: play ? Math.round(play.cx - center) : null,
    items,
  };
})()`;
const resp = await send("Runtime.evaluate", {
  expression: expr,
  returnByValue: true,
  awaitPromise: true,
});
console.log(JSON.stringify(resp.result?.result?.value ?? resp.result, null, 2));
ws.close();
