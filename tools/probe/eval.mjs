// 在 Android WebView 里执行脚本文件，不订阅 console，避免其它智能体的日志噪声
// 用法：node .probe/notif/eval.mjs <jsFile> [timeoutMs]
import { readFileSync } from "node:fs";
import WebSocket from "ws";

const jsFile = process.argv[2];
const timeoutMs = Number(process.argv[3] ?? 120000);
const body = readFileSync(jsFile, "utf8");

const targets = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.error("没有 page 目标");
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

/** 发送一条 CDP 请求并等待回包 */
const send = (method, params) =>
  new Promise((res) => {
    const id = ++seq;
    waiters.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });

const timer = setTimeout(() => {
  console.log("TIMEOUT");
  ws.close();
  process.exit(3);
}, timeoutMs);

const resp = await send("Runtime.evaluate", {
  expression: `(async () => { ${body} })()`,
  awaitPromise: true,
  returnByValue: true,
  userGesture: true,
});
clearTimeout(timer);

if (resp.result?.exceptionDetails) {
  console.error("EXCEPTION:", JSON.stringify(resp.result.exceptionDetails, null, 2));
  process.exit(2);
}
const value = resp.result?.result?.value;
console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
ws.close();
