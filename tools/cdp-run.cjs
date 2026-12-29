// 在无头浏览器里执行一段异步 JS 并打印结果（走 CDP）
// 用法：node tools/cdp-run.mjs <端口> <URL 关键字> <表达式文件>
const fs = require("fs");

const port = process.argv[2] || "9334";
const wantUrl = process.argv[3] || "8100";
const exprFile = process.argv[4];
const expr = fs.readFileSync(exprFile, "utf8");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((x) => x.type === "page" && x.url.includes(wantUrl));
    } catch (e) { /* devtools 未就绪 */ }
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
  const r = await send("Runtime.evaluate", {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
    timeout: 180000,
  });
  const val = r.result && r.result.result;
  if (r.result && r.result.exceptionDetails) {
    console.log("EXCEPTION " + JSON.stringify(r.result.exceptionDetails.exception || r.result.exceptionDetails));
  }
  console.log(typeof val === "object" ? JSON.stringify(val.value, null, 1) : String(val && val.value));
  ws.close();
  process.exit(0);
})();
