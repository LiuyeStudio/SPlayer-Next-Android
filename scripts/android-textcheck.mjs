/**
 * 检查真机/模拟器上的文字是否可见
 *
 * 抓一张整屏截图，再在页面里用 canvas 逐像素比较「文字元素的实际颜色」与「声明的前景色」，
 * 用来发现「文字被渲染成纯色块 / 完全看不见」这类问题
 *
 * 用法：`node scripts/android-textcheck.mjs [选择器]`
 */

const CDP_HOST = "http://127.0.0.1:9222";

/** 默认检查的标题与正文选择器 */
const DEFAULT_SELECTOR = "h1, h2, h3, h4, [class*=title], .text-on-surface";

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
 * 发送一条 CDP 命令并等待结果
 * @param socket - CDP 连接
 * @param method - 命令名
 * @param params - 参数
 * @returns 命令结果
 */
const send = (socket, method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = Math.floor(Math.random() * 1e6);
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

/**
 * 在页面里求值并取回可序列化结果
 * @param socket - CDP 连接
 * @param expression - 待执行表达式
 * @returns 求值结果
 */
const evaluate = async (socket, expression) => {
  const result = await send(socket, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text);
  }
  return result.result?.value;
};

const main = async () => {
  const selector = process.argv[2] ?? DEFAULT_SELECTOR;
  const socket = new WebSocket(await resolveTarget());
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  if (process.env.DARK === "1") {
    await send(socket, "Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "dark" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 800));
  }

  const shot = await send(socket, "Page.captureScreenshot", { format: "png" });
  const report = await evaluate(
    socket,
    `(async () => {
      const img = new Image();
      img.src = "data:image/png;base64,${shot.data}";
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const ratioX = img.naturalWidth / window.innerWidth;
      const ratioY = img.naturalHeight / window.innerHeight;
      const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const parseColor = (value) => {
        const match = value.match(/[\\d.]+/g);
        return match ? match.slice(0, 3).map(Number) : [0, 0, 0];
      };
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})].slice(0, 40);
      return nodes.map((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8) {
          return null;
        }
        const style = getComputedStyle(el);
        const declared = parseColor(style.color);
        const declaredLum = luminance(...declared);
        const x = Math.max(0, Math.round(rect.left * ratioX));
        const y = Math.max(0, Math.round(rect.top * ratioY));
        const w = Math.min(canvas.width - x, Math.max(1, Math.round(rect.width * ratioX)));
        const h = Math.min(canvas.height - y, Math.max(1, Math.round(rect.height * ratioY)));
        const data = ctx.getImageData(x, y, w, h).data;
        let ink = 0;
        let white = 0;
        let total = 0;
        const histogram = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = luminance(r, g, b);
          const distance = Math.abs(r - declared[0]) + Math.abs(g - declared[1]) + Math.abs(b - declared[2]);
          total += 1;
          if (distance < 120) ink += 1;
          if (lum > 240) white += 1;
          const key = (r >> 5) + "," + (g >> 5) + "," + (b >> 5);
          histogram.set(key, (histogram.get(key) ?? 0) + 1);
        }
        return {
          tag: el.tagName,
          text: (el.textContent || "").trim().slice(0, 18),
          declaredColor: style.color,
          declaredLum: Math.round(declaredLum),
          inkRatio: +(ink / total).toFixed(3),
          whiteRatio: +(white / total).toFixed(3),
          distinctColors: histogram.size,
          size: [w, h],
        };
      }).filter(Boolean);
    })()`,
  );

  const suspicious = report.filter(
    (item) => item.inkRatio < 0.01 || item.whiteRatio > 0.9 || item.distinctColors <= 2,
  );
  console.log(
    JSON.stringify({ total: report.length, suspicious, sample: report.slice(0, 12) }, null, 2),
  );
  socket.close();
};

await main();
