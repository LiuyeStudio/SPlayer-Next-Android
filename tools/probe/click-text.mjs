// 按文本定位页面元素并发送真实鼠标点击（CDP Input 域，事件为 trusted）
// 用法：node .probe/it/click-text.mjs "<要匹配的文本>" [索引]
const port = 9333;
const needle = process.argv[2] || "";
const index = Number(process.argv[3] || 0);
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
  if (resp.result?.exceptionDetails) {
    console.error("EXCEPTION", resp.result.exceptionDetails.text);
    return null;
  }
  return resp.result?.result?.value;
};
const target = await evaluate(`(() => {
  const needle = ${JSON.stringify(needle)};
  const leaves = [...document.querySelectorAll('*')].filter(
    (el) => el.children.length === 0 && el.textContent.trim() === needle,
  );
  const el = leaves[${index}] || null;
  if (!el) return null;
  let row = el;
  for (let i = 0; i < 6 && row.parentElement; i += 1) {
    const style = getComputedStyle(row);
    if (style.cursor === 'pointer' || row.getAttribute('role') === 'row' || row.dataset.index) break;
    row = row.parentElement;
  }
  const rect = (row || el).getBoundingClientRect();
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, cls: (row.className || '').toString().slice(0, 80) };
})()`);
if (!target) {
  console.error("未找到目标元素");
  process.exit(1);
}
await send("Input.dispatchMouseEvent", {
  type: "mousePressed",
  x: target.x,
  y: target.y,
  button: "left",
  clickCount: 1,
});
await send("Input.dispatchMouseEvent", {
  type: "mouseReleased",
  x: target.x,
  y: target.y,
  button: "left",
  clickCount: 1,
});
console.log(JSON.stringify(target));
ws.close();
