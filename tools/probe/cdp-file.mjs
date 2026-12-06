// 从文件读取 JS 并包成 async IIFE 执行，不订阅 console 事件（避免日志刷屏）
// 用法：node .probe/it/cdp-file.mjs <jsFile> [--json]
import { readFileSync } from "node:fs";
import WebSocket from "ws";

const port = 9333;
const file = process.argv[2];
const asJson = process.argv.includes("--json");
const expression = `(async()=>{${readFileSync(file, "utf8")}})()`;

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.error("no page target", JSON.stringify(targets, null, 2));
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

const send = (method, params) =>
  new Promise((res) => {
    const id = ++seq;
    waiters.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });

const resp = await send("Runtime.evaluate", {
  expression,
  awaitPromise: true,
  returnByValue: true,
  userGesture: true,
});

if (resp.result?.exceptionDetails) {
  console.error("EXCEPTION:", resp.result.exceptionDetails.exception?.description ?? "unknown");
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
