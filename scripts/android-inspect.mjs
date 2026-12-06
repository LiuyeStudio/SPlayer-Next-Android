/**
 * 连真机/模拟器 WebView 的 CDP 端口，执行一段表达式并打印结果
 *
 * 用法：先 `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`，
 * 然后 `node scripts/android-inspect.mjs <表达式文件>`；设 `DARK=1` 可模拟深色配色方案
 */

import { readFile } from "node:fs/promises";

const CDP_HOST = "http://127.0.0.1:9222";

let messageId = 1;

/**
 * 取第一条 WebView 页面的调试地址
 * @returns CDP WebSocket 地址
 */
const resolveTarget = async () => {
  const response = await fetch(`${CDP_HOST}/json/list`);
  const targets = await response.json();
  const page = targets.find((item) => typeof item.webSocketDebuggerUrl === "string");
  if (!page) {
    throw new Error("没有可用的 WebView 调试目标");
  }
  return page.webSocketDebuggerUrl;
};

/**
 * 向 CDP 发送一条命令并等待响应
 * @param socket - CDP 连接
 * @param method - CDP 方法名
 * @param params - 方法参数
 * @returns 命令结果
 */
const send = (socket, method, params) =>
  new Promise((resolve, reject) => {
    const id = messageId;
    messageId += 1;
    const onMessage = (event) => {
      const payload = JSON.parse(event.data);
      if (payload.id !== id) {
        return;
      }
      socket.removeEventListener("message", onMessage);
      if (payload.error) {
        reject(new Error(payload.error.message));
        return;
      }
      resolve(payload.result);
    };
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });

const main = async () => {
  const file = process.argv[2];
  if (!file) {
    throw new Error("需要传入表达式文件路径");
  }
  const expression = await readFile(file, "utf8");
  const socket = new WebSocket(await resolveTarget());
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  if (process.env.DARK === "1" || process.env.DARK === "0") {
    await send(socket, "Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-color-scheme", value: process.env.DARK === "1" ? "dark" : "light" },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  const result = await send(socket, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    includeCommandLineAPI: true,
  });
  console.log(JSON.stringify(result?.result?.value, null, 2));
  socket.close();
};

await main();
