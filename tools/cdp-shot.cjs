// 无头浏览器截图：等页面里某个条件成立后截图（走 CDP）
// 用法：node tools/cdp-shot.cjs <端口> <URL关键字> <等待表达式> <输出PNG> [超时秒]
const fs = require("fs");

const port = process.argv[2] || "9338";
const wantUrl = process.argv[3] || "8100";
const waitExpr = process.argv[4] || "true";
const outPng = process.argv[5] || "shot.png";
const timeoutSec = Number(process.argv[6] || 120);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((x) => x.type === "page" && x.url.includes(wantUrl));
    } catch (e) { /* 未就绪 */ }
    if (!target) await sleep(500);
  }
  if (!target) { console.log("NO-TARGET"); process.exit(1); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  let id = 0;
  const waiting = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  });
  const send = (method, params) => new Promise((res) => {
    const mid = ++id; waiting.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await send("Runtime.enable", {});
  await send("Page.enable", {});
  const t0 = Date.now();
  let ok = false;
  while ((Date.now() - t0) / 1000 < timeoutSec) {
    const r = await send("Runtime.evaluate", { expression: `(() => { try { return !!(${waitExpr}); } catch (e) { return false; } })()`, returnByValue: true });
    if (r.result && r.result.result && r.result.result.value === true) { ok = true; break; }
    await sleep(600);
  }
  await sleep(900); // 让 rAF 把最后一帧画完
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const data = shot.result && shot.result.data;
  if (!data) { console.log("截图失败"); process.exit(1); }
  fs.writeFileSync(outPng, Buffer.from(data, "base64"));
  console.log((ok ? "已等到条件，截图 " : "超时但还是截了图 ") + outPng + "  " + Math.round((Date.now() - t0) / 1000) + "s");
  ws.close();
  process.exit(0);
})();
