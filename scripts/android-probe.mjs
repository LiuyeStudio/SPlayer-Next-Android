import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const ua =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const url = process.argv[2] || "http://127.0.0.1:8099/";
const waitMs = Number(process.argv[3] || 20000);
const shimPath = process.argv[4] || "";
const shim = shimPath ? readFileSync(shimPath, "utf8") : "";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = spawn(
  edge,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--remote-debugging-port=9222",
    `--user-agent=${ua}`,
    "--window-size=420,900",
    "about:blank",
  ],
  { stdio: "ignore" },
);

let socket;
const events = [];
const send = (method, params = {}) =>
  socket.send(JSON.stringify({ id: ++send.id, method, params }));
send.id = 0;

const describeValue = (value) => {
  if (!value) return "";
  if (value.description) return value.description;
  if ("value" in value) {
    const text = typeof value.value === "string" ? value.value : JSON.stringify(value.value);
    return text?.slice(0, 400) ?? "";
  }
  return value.type;
};

const main = async () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const list = await (await fetch("http://127.0.0.1:9222/json/list")).json();
      const page = list.find((target) => target.type === "page");
      if (page) {
        socket = new WebSocket(page.webSocketDebuggerUrl);
        break;
      }
    } catch {}
    await sleep(300);
  }
  if (!socket) throw new Error("devtools not reachable");

  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  socket.onmessage = (message) => {
    const payload = JSON.parse(message.data);
    if (payload.method === "Runtime.consoleAPICalled") {
      const text = payload.params.args.map(describeValue).join(" ");
      events.push(`[console.${payload.params.type}] ${text}`);
    } else if (payload.method === "Runtime.exceptionThrown") {
      const details = payload.params.exceptionDetails;
      events.push(
        `[exception] ${details.text} ${describeValue(details.exception)} @ ${details.url}:${details.lineNumber}`,
      );
    } else if (payload.method === "Log.entryAdded") {
      const entry = payload.params.entry;
      if (entry.level !== "verbose")
        events.push(`[log.${entry.level}] ${entry.text} ${entry.url ?? ""}`);
    } else if (payload.method === "Network.loadingFailed") {
      events.push(`[network.failed] ${payload.params.errorText} ${payload.params.type}`);
    } else if (payload.method === "Network.responseReceived") {
      const response = payload.params.response;
      if (response.status >= 400) events.push(`[network.${response.status}] ${response.url}`);
    }
  };

  send("Runtime.enable");
  send("Log.enable");
  send("Network.enable");
  send("Page.enable");
  send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await sleep(300);
  if (shim) {
    send("Page.addScriptToEvaluateOnNewDocument", { source: shim });
    await sleep(200);
  }
  send("Page.navigate", { url });
  await sleep(waitMs);

  const probe = await new Promise((resolve) => {
    const id = ++send.id;
    const handler = (message) => {
      const payload = JSON.parse(message.data);
      if (payload.id !== id) return;
      socket.removeEventListener("message", handler);
      resolve(payload.result?.result?.value);
    };
    socket.addEventListener("message", handler);
    socket.send(
      JSON.stringify({
        id,
        method: "Runtime.evaluate",
        params: {
          returnByValue: true,
          expression: `(() => {
            const splash = document.getElementById("app-loading");
            const app = document.getElementById("app");
            return {
              href: location.href,
              readyState: document.readyState,
              api: typeof window.api,
              capacitor: typeof window.Capacitor,
              splashPresent: !!splash,
              splashStarted: splash?.className ?? "",
              appChildren: app?.childElementCount ?? -1,
              appHtmlLength: app?.innerHTML?.length ?? -1,
              bodyText: document.body.innerText.slice(0, 200),
              shimCalls: (window.__shimCalls ?? []).slice(-25),
            };
          })()`,
        },
      }),
    );
  });

  console.log("PROBE", JSON.stringify(probe, null, 2));
  console.log(`EVENTS (${events.length})`);
  for (const event of events) console.log(event);

  const shotPath = process.argv[5] || "probe-shot.png";
  const shot = await new Promise((resolve) => {
    const id = ++send.id;
    const handler = (message) => {
      const payload = JSON.parse(message.data);
      if (payload.id !== id) return;
      socket.removeEventListener("message", handler);
      resolve(payload.result?.data);
    };
    socket.addEventListener("message", handler);
    socket.send(JSON.stringify({ id, method: "Page.captureScreenshot", params: {} }));
  });
  if (shot) {
    writeFileSync(shotPath, Buffer.from(shot, "base64"));
    console.log(`SCREENSHOT ${shotPath}`);
  }
};

main()
  .catch((error) => {
    console.error("FAILED", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    socket?.close();
    browser.kill();
    await sleep(200);
  });
