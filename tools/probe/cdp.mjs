// 通过 CDP 在 Android WebView 里执行 JS
// 用法：node .probe/it/cdp.mjs "<表达式>" [--json]
import WebSocket from "ws";

const port = 9333;
const expr = process.argv[2] ?? "1+1";
const asJson = process.argv.includes("--json");

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.error("没有 page 目标", JSON.stringify(targets, null, 2));
  process.exit(1);
}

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

const resp = await send("Runtime.evaluate", {
  expression: expr,
  awaitPromise: true,
  returnByValue: true,
  userGesture: true,
});

if (resp.result?.exceptionDetails) {
  console.error("EXCEPTION:", JSON.stringify(resp.result.exceptionDetails, null, 2));
  process.exit(2);
}

const value = resp.result?.result?.value;
console.log(
  asJson
    ? JSON.stringify(value, null, 2)
    : typeof value === "string"
      ? value
      : JSON.stringify(value),
);
ws.close();
