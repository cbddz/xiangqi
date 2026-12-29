// 引擎自测（Node 侧）：直接拉起 kuihuafish 的 wasm，量一下各深度耗时与分值
// 用法：node web/tests/engine.probe.cjs
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const VENDOR = path.join(__dirname, "..", "vendor", "kuihuafish");
const NET_NAME = "xiangqi-c07e94a5c7cb.nnue";
const START = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w - - 0 1";

// web/ 目录的 package.json 声明了 "type":"module"，.js 会被当成 ESM 加载，
// 而 wasm 胶水是 UMD 写法（靠 module.exports 导出），所以要拷一份 .cjs 再 require。
const GLUE = path.join(__dirname, "..", "..", ".tmpnpm", "kuihuafish.cjs");
if (!fs.existsSync(GLUE)) fs.copyFileSync(path.join(VENDOR, "kuihuafish.js"), GLUE);
const required = require(GLUE);
const KuihuaFish = typeof required === "function" ? required : required.default || required;
// wasm 本体按 locateFile 从 vendor 目录读，胶水的脚本位置不影响它

const raw = new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(VENDOR, "xiangqi-net.data"))));
console.log("net 解压后 " + (raw.length / 1048576).toFixed(2) + " MB");

const arg = {};
arg.locateFile = (p) => path.join(VENDOR, p);
arg.preRun = [() => {
  try {
    arg.FS_createDataFile("/", NET_NAME, raw, true, true, false);
    console.log("网络已写入虚拟文件系统");
  } catch (e) {
    console.log("写网络失败:", e.message);
  }
}];

let buf = [];
let waits = [];
arg.addMessageListener = null; // 由 preamble 赋值

const t0 = Date.now();
const p = KuihuaFish(arg);
if (p && p.catch) p.catch((e) => console.log("引擎 promise 失败:", e.message || e));

function waitReady(ms) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("就绪超时")), ms);
    const tick = setInterval(() => {
      if (typeof arg.postMessage === "function" && typeof arg.addMessageListener === "function") {
        clearInterval(tick);
        arg.addMessageListener(onLine);
        arg.postMessage("uci");
        arg.postMessage("setoption name UCI_ShowWDL value true");
        arg.postMessage("isready");
        waits.push(() => { clearTimeout(t); res(); });
      }
    }, 20);
  });
}

let cur = null;
function onLine(line) {
  if (line === "readyok") { const w = waits.shift(); if (w) w(); return; }
  if (line.startsWith("info ") && cur && !line.startsWith("info string")) {
    const m = line.match(/\bdepth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+)(?:.*?\bwdl (\d+) (\d+) (\d+))?.*?\bpv (.+)$/);
    if (m) {
      cur.depth = Number(m[1]);
      cur.last = { multipv: Number(m[2]), kind: m[3], val: Number(m[4]), wdl: m[5] ? [Number(m[5]), Number(m[6]), Number(m[7])] : null, pv0: m[8].split(" ")[0] };
    }
    return;
  }
  if (line.startsWith("bestmove") && cur) {
    const best = line.split(/\s+/)[1];
    const c = cur; cur = null;
    c.resolve({ best, depth: c.depth, last: c.last });
  }
}

function go(fen, depth, multipv) {
  return new Promise((resolve) => {
    cur = { resolve, depth: 0, last: null };
    arg.postMessage("position fen " + fen);
    arg.postMessage("setoption name MultiPV value " + (multipv || 1));
    arg.postMessage("go depth " + depth + " multipv " + (multipv || 1));
  });
}

(async () => {
  try {
    await waitReady(30000);
    console.log("就绪耗时 " + (Date.now() - t0) + " ms");

    for (const d of [2, 4, 6, 8, 10, 12, 14]) {
      const t = Date.now();
      const r = await go(START, d, 1);
      console.log(`depth=${d} best=${r.best} score=${r.last ? r.last.kind + " " + r.last.val : "?"} wdl=${r.last && r.last.wdl} 用时 ${Date.now() - t} ms`);
    }

    const t = Date.now();
    const multi = await go(START, 8, 3);
    console.log(`multipv3 best=${multi.best} last=${JSON.stringify(multi.last)} 用时 ${Date.now() - t} ms`);

    const pos = "3k5/4P4/9/9/9/9/9/9/4R4/3K5 w - - 0 1";
    const t2 = Date.now();
    const r2 = await go(pos, 12, 1);
    console.log(`残局 depth=12 best=${r2.best} score=${r2.last && r2.last.kind + " " + r2.last.val} 用时 ${Date.now() - t2} ms`);
    console.log("PROBE-OK");
  } catch (e) {
    console.log("FAILED: " + (e && e.message ? e.message : e));
  }
  process.exit(0);
})();
