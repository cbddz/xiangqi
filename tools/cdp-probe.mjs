// 无头 Edge 探针：连 CDP，轮询页面里的 #log，直到出现结束标记
// 用法：node tools/cdp-probe.mjs <端口> <页面 URL 关键字> <结束标记> [超时秒]
const port = process.argv[2] || "9333";
const wantUrl = process.argv[3] || "_probe";
const doneMark = process.argv[4] || "PROBE-DONE";
const timeoutSec = Number(process.argv[5] || 240);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const t = list.find((x) => x.type === "page" && x.url.includes(wantUrl));
      if (t && t.webSocketDebuggerUrl) return t;
    } catch (e) { /* devtools 还没起来 */ }
    await sleep(500);
  }
  throw new Error("没找到调试目标");
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws));
    ws.addEventListener("error", (e) => reject(new Error("WS 连接失败")));
  });
}

(async () => {
  const target = await findTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  let id = 0;
  const waiting = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    }
  });
  const send = (method, params) => new Promise((resolve) => {
    const mid = ++id;
    waiting.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await send("Runtime.enable", {});
  const t0 = Date.now();
  let text = "";
  while ((Date.now() - t0) / 1000 < timeoutSec) {
    const r = await send("Runtime.evaluate", {
      expression: "(document.getElementById('log')||{}).textContent||''",
      returnByValue: true,
    });
    text = (r.result && r.result.result && r.result.result.value) || "";
    if (text.includes(doneMark)) break;
    await sleep(800);
  }
  console.log(text);
  console.log("---- 用时 " + Math.round((Date.now() - t0) / 1000) + "s ----");
  ws.close();
  process.exit(text.includes(doneMark) ? 0 : 1);
})();
