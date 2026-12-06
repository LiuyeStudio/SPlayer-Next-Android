// 音源插件端到端验收：安装 → 等就绪 → 看 sources → 搜索 → 取播放地址
// 用法：node .probe/it/plugin-test.mjs
import WebSocket from "ws";

const CDP_PORT = 9333;
/** 宿主静态服务，指向 D:\music\.Resours\V261117 */
const FILE_HOST = "http://127.0.0.1:8100";

/** 验收样本：目录 + 文件名（含中文与空格，拼 URL 时必须编码） */
const SAMPLES = [
  ["一般", "稳定版音源 v1.0.3.js"],
  ["一般", "念心音源 v1.0.2.js"],
  ["一般", "幻音音源 v3.js"],
  ["优质", "墨澜音乐源v2.3.8.js"],
];

const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) throw new Error("没有找到 WebView page 目标");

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

/** 在页面里执行表达式并取回值 */
const evaluate = async (expression) => {
  const id = ++seq;
  const reply = await new Promise((res) => {
    waiters.set(id, res);
    ws.send(
      JSON.stringify({
        id,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true },
      }),
    );
  });
  if (reply.result?.exceptionDetails) {
    throw new Error(reply.result.exceptionDetails.exception?.description ?? "页面执行异常");
  }
  return reply.result?.result?.value;
};

/** 安装一个样本并等待其就绪 */
const installSample = async ([dir, name]) => {
  const url = `${FILE_HOST}/${encodeURIComponent(dir)}/${encodeURIComponent(name)}`;
  const installed = await evaluate(
    `(async()=>{try{return JSON.stringify(await window.api.plugins.installFromUrl(${JSON.stringify(url)}))}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)})}})()`,
  );
  const result = JSON.parse(installed);
  if (!result.ok) return { name, ok: false, stage: "install", detail: result.error ?? "未知" };

  const waited = await evaluate(
    `(async()=>{const list=await window.api.plugins.list(${JSON.stringify(result.id)});const p=list.find(i=>i.manifest.id===${JSON.stringify(result.id)});if(!p)return JSON.stringify({state:"missing"});const s=p.sources||(p.status&&p.status.sources)||{};return JSON.stringify({state:(p.status&&p.status.state)||p.state,sources:Object.keys(s),enabled:p.enabled})})()`,
  );
  const info = JSON.parse(waited);
  if (info.state !== "ready") {
    return { name, ok: false, stage: "load", detail: `${info.state}` };
  }
  const sources = info.sources ?? [];
  if (sources.length === 0) return { name, ok: false, stage: "sources", detail: "sources 为空" };

  const source = sources[0];
  const searchRaw = await evaluate(
    `(async()=>{try{const r=await window.api.plugins.search({pluginId:${JSON.stringify(result.id)},source:${JSON.stringify(source)},keyword:"周杰伦",type:"song",page:1,limit:5});return JSON.stringify(r).slice(0,1500)}catch(e){return JSON.stringify({error:String(e&&e.message||e)})}})()`,
  );
  const search = JSON.parse(searchRaw);
  const songs = search.items ?? search.songs ?? search.list ?? [];
  if (search.error || songs.length === 0) {
    return { name, ok: false, stage: "search", source, detail: searchRaw.slice(0, 300) };
  }

  const first = songs[0];
  const musicInfo = first.plugin?.musicInfo ?? { songmid: first.songmid ?? first.id };
  const urlRaw = await evaluate(
    `(async()=>{try{const r=await window.api.plugins.resolveUrl({pluginId:${JSON.stringify(result.id)},source:${JSON.stringify(source)},quality:"128k",musicInfo:${JSON.stringify(musicInfo)}});return JSON.stringify(r).slice(0,600)}catch(e){return JSON.stringify({error:String(e&&e.message||e)})}})()`,
  );
  return { name, ok: true, stage: "url", source, songs: songs.length, url: urlRaw.slice(0, 240) };
};

const results = [];
for (const sample of SAMPLES) {
  try {
    results.push(await installSample(sample));
  } catch (error) {
    results.push({
      name: sample[1],
      ok: false,
      stage: "exception",
      detail: String(error?.message ?? error),
    });
  }
}

console.log(JSON.stringify(results, null, 2));
ws.close();
