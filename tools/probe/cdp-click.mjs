// 用 CDP 真实输入事件点击页面元素，先由表达式返回坐标
// 用法：node .probe/it/cdp-click.mjs .probe/it/expr-point.js [--double]
import { readFileSync } from "node:fs";
import WebSocket from "ws";

const port = 9333;
const expr = readFileSync(process.argv[2], "utf8");
const asDouble = process.argv.includes("--double");

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl, {
  perMessageDeflate: false,
  maxPayload: 64 * 1024 * 1024,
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

/** 发送 CDP 请求并等待回包 */
const send = (method, params) =>
  new Promise((res) => {
    const id = ++seq;
    waiters.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });

const pointResp = await send("Runtime.evaluate", {
  expression: expr,
  awaitPromise: true,
  returnByValue: true,
});
if (pointResp.result?.exceptionDetails) {
  console.error("EXCEPTION:", JSON.stringify(pointResp.result.exceptionDetails, null, 2));
  process.exit(2);
}
const point = pointResp.result.result.value;
const clamp = (value) => Math.round(value);

/** 派发一次按下与抬起 */
const press = async (clickCount) => {
  const base = { x: clamp(point.x), y: clamp(point.y), button: "left", buttons: 1, clickCount };
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: base.x, y: base.y, buttons: 0 });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
  await new Promise((r) => setTimeout(r, 40));
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base, buttons: 0 });
};

await press(1);
if (asDouble) {
  await new Promise((r) => setTimeout(r, 60));
  await press(2);
}
await new Promise((r) => setTimeout(r, 500));
console.log(JSON.stringify({ clicked: point }));
ws.close();
