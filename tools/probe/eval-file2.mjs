// 读取本地 JS 文件并在页面里以 async IIFE 执行，返回其结果
// 用法：node .probe/it/eval-file2.mjs <脚本相对路径>
import { readFileSync } from "node:fs";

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
const source = readFileSync(process.argv[2], "utf8");
const expression = `(async () => {\n${source}\n})()`;
const resp = await send("Runtime.evaluate", {
  expression,
  returnByValue: true,
  awaitPromise: true,
});
if (resp.result?.exceptionDetails) {
  console.error(
    "EXCEPTION",
    resp.result.exceptionDetails.text,
    resp.result.exceptionDetails.exception?.description?.slice(0, 400),
  );
} else {
  console.log(JSON.stringify(resp.result?.result?.value, null, 2));
}
ws.close();
