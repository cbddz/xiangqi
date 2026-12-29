/* 皮卡鱼（KuihuaFish）WASM 引擎 —— 跑在 Web Worker 里
 *
 * 为什么另起 Worker：引擎搜索是死循环级别的计算，放主线程会把 3D 棋盘动画卡住。
 * 这里只管"收 UCI 命令 → 吐 info/bestmove"，业务口径（难度、求助、胜率）在主线程算。
 *
 * 引擎本体：web/vendor/kuihuafish/（皮卡鱼 2026-09-06 的修改版，单线程 WebAssembly，
 * GPL-3.0，见同目录 COPYING.md / SOURCE.md）。神经网络 xiangqi-net.data 是
 * xiangqi-c07e94a5c7cb.nnue 的 gzip，解压后写进引擎虚拟文件系统（默认网络名，不用设 EvalFile）。
 *
 * 与引擎的通信走它自带的 Asyncify 队列：
 *   Module.postMessage(cmd)        发一行命令
 *   Module.addMessageListener(fn)  收一行输出
 */

const VENDOR = new URL("../vendor/kuihuafish/", self.location.href).href;
const NET_NAME = "xiangqi-c07e94a5c7cb.nnue"; // 引擎默认网络名，必须用这个名字

// 神经网络 4.66MB，放本仓库的 GitHub Pages 上在部分网络里只有十几 KB/s（实测 12KB/s，要等 6 分钟）。
// 同一个包也在 npm 上，各家 CDN 实测速度差别很大而且会波动（同一镜像 360KB/s ~ 1.7MB/s），
// 所以按顺序试，每条线路都带"太慢就换"的闸门，最后回落到同源 vendor。
const NET_SOURCES = [
  { base: "https://cdn.jsdelivr.net/npm/xiaokuihua-engine-xiangqi@1.0.1/", label: "jsDelivr" },
  { base: "https://fastly.jsdelivr.net/npm/xiaokuihua-engine-xiangqi@1.0.1/", label: "jsDelivr/fastly" },
  { base: "https://gcore.jsdelivr.net/npm/xiaokuihua-engine-xiangqi@1.0.1/", label: "jsDelivr/gcore" },
  { base: "https://unpkg.com/xiaokuihua-engine-xiangqi@1.0.1/", label: "unpkg" },
  { base: VENDOR, label: "本站" },
];
const STALL_MS = 6000;        // 连续这么久没有新字节就当线路死了
const GATE_MS = 6000;         // 起步这么久还没下到 8%，就当这条线路太慢
const GATE_FRACTION = 0.08;

let mod = null;          // emscripten Module（就是传进去的那个对象）
let ready = false;
let booting = null;

// 当前搜索的状态
let current = null;      // {resolve, reject, lines:Map(multipv->info), depth:0, nodes:0}
let readyWaiters = [];

function post(msg) {
  self.postMessage(msg);
}

function status(phase, progress, message) {
  post({ type: "status", phase, progress: progress == null ? null : progress, message: message || "" });
}

// ---------------------------------------------------------------- 环境探测
// 标准 emscripten 的 SIMD 探测段：能通过校验就说明浏览器支持 wasm-simd
function hasSimd() {
  try {
    return WebAssembly.validate(new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ]));
  } catch (e) {
    return false;
  }
}

// ---------------------------------------------------------------- 下载 / 解压
async function readAll(res, onProgress) {
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !res.body.getReader) return new Uint8Array(await res.arrayBuffer());

  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(got, total);
  }
  const out = new Uint8Array(got);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("这个浏览器不支持 DecompressionStream（请用 Chrome/Edge 80+ 或 Safari 16.4+）");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

// 从一个 URL 拉完整文件，两道闸门：
//   STALL_MS 没有新字节 → 这条线路死了
//   GATE_MS 之后还没下到 GATE_FRACTION → 这条线路太慢，换下一条（免得用户在 10KB/s 的线路上干等 6 分钟）
async function fetchBytes(url, onProgress) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const abort = () => { if (ctrl) ctrl.abort(); };
  let stallTimer = setTimeout(abort, STALL_MS);
  let gateTimer = setTimeout(abort, GATE_MS);
  const bump = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(abort, STALL_MS);
  };
  try {
    const res = await fetch(url, ctrl ? { cache: "force-cache", signal: ctrl.signal } : { cache: "force-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const total0 = Number(res.headers.get("content-length")) || 0;
    const bytes = await readAll(res, (got, total) => {
      bump();
      onProgress(got, total || total0);
      if (total || total0) {
        if (got / (total || total0) >= GATE_FRACTION) clearTimeout(gateTimer);
      }
    });
    return bytes;
  } finally {
    clearTimeout(stallTimer);
    clearTimeout(gateTimer);
  }
}

// ---------------------------------------------------------------- UCI 输出解析
function parseInfo(line) {
  const tk = line.split(/\s+/);
  const out = { depth: 0, multipv: 1, cp: null, mate: null, wdl: null, nodes: 0, pv: [], time: 0 };
  for (let i = 1; i < tk.length; i++) {
    const t = tk[i];
    if (t === "depth") out.depth = Number(tk[++i]) || 0;
    else if (t === "multipv") out.multipv = Number(tk[++i]) || 1;
    else if (t === "nodes") out.nodes = Number(tk[++i]) || 0;
    else if (t === "time") out.time = Number(tk[++i]) || 0;
    else if (t === "score") {
      const kind = tk[++i];
      const val = Number(tk[++i]);
      if (kind === "cp") out.cp = val;
      else if (kind === "mate") out.mate = val;
    } else if (t === "wdl") {
      out.wdl = [Number(tk[++i]) || 0, Number(tk[++i]) || 0, Number(tk[++i]) || 0];
    } else if (t === "pv") {
      out.pv = tk.slice(i + 1);
      break;
    }
  }
  return out;
}

function onLine(line) {
  if (!line) return;
  if (line.startsWith("info ")) {
    if (line.startsWith("info string")) return;
    const inf = parseInfo(line);
    if (current && inf.pv.length) {
      // 同一 multipv 保留最深的一行
      const prev = current.lines.get(inf.multipv);
      if (!prev || inf.depth >= prev.depth) current.lines.set(inf.multipv, inf);
      if (inf.depth > current.depth) current.depth = inf.depth;
      if (inf.nodes > current.nodes) current.nodes = inf.nodes;
    }
    return;
  }
  if (line.startsWith("bestmove")) {
    const mv = line.split(/\s+/)[1] || null;
    finish(mv);
    return;
  }
  if (line === "readyok") {
    ready = true;
    const ws = readyWaiters;
    readyWaiters = [];
    ws.forEach((w) => w());
    post({ type: "readyok" });
    return;
  }
  // id name / uciok / 其它都忽略
}

function finish(best) {
  const cur = current;
  if (!cur) return;
  current = null;
  const lines = [...cur.lines.values()]
    .sort((a, b) => a.multipv - b.multipv)
    .map((l) => ({
      multipv: l.multipv,
      depth: l.depth,
      cp: l.cp,
      mate: l.mate,
      wdl: l.wdl,
      nodes: l.nodes,
      time: l.time,
      pv: l.pv,
    }));
  cur.resolve({ best: best === "(none)" ? null : best, lines, depth: cur.depth, nodes: cur.nodes });
}

// ---------------------------------------------------------------- 启动
function waitFor(fn, ms) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      if (fn()) return resolve();
      if (Date.now() - t0 > ms) return reject(new Error("等待引擎初始化超时"));
      setTimeout(tick, 30);
    };
    tick();
  });
}

// 加载胶水脚本：先按刚才下载成功的来源取，失败再试别的来源（最后一定是本站 vendor）；
// SIMD 版加载失败（老浏览器/老 CPU）就退回通用版。
async function loadGlue(preferred, simd) {
  const bases = [preferred, VENDOR];
  for (const s of NET_SOURCES) {
    if (!bases.includes(s.base)) bases.push(s.base);
  }
  const names = simd ? ["kuihuafish.js", "kuihuafish-nosimd.js"] : ["kuihuafish-nosimd.js"];
  for (const b of bases) {
    for (const n of names) {
      try {
        importScripts(b + n);
      } catch (e) {
        continue;
      }
      if (typeof self.KuihuaFish === "function") return { base: b, file: n };
    }
  }
  throw new Error("引擎脚本加载失败（CDN 与本站都不通）");
}

async function boot() {
  status("download", 0, "下载神经网络 xiangqi-net.data（约 4.7 MB，只需一次，之后走浏览器缓存）");

  // 按线路表依次试，失败或太慢就换下一条，最后一定是本站
  let gz = null;
  let base = VENDOR;
  let lastErr = null;
  for (const s of NET_SOURCES) {
    try {
      gz = await fetchBytes(s.base + "xiangqi-net.data", (got, total) => {
        status("download", total ? Math.round((got / total) * 100) : null, "下载神经网络（" + s.label + "）");
      });
      base = s.base;
      break;
    } catch (e) {
      lastErr = e;
      gz = null;
      status("download", 0, "这条线路不通或太慢（" + s.label + "），换一条");
    }
  }
  if (!gz) throw new Error("神经网络下载失败：" + ((lastErr && lastErr.message) || lastErr));

  status("decompress", null, "解压神经网络");
  const raw = await gunzip(gz);

  status("boot", null, "启动引擎");
  const simd = hasSimd();
  const glue = await loadGlue(base, simd);
  base = glue.base;
  const factory = self.KuihuaFish;
  if (typeof factory !== "function") throw new Error("引擎脚本没有导出 KuihuaFish");

  const arg = {};
  // Worker 里跑胶水脚本时，它自己找不到 .wasm 的相对路径（会解析到页面目录去），
  // 这里直接指定：.wasm 跟胶水脚本同一个来源（CDN 或本站 vendor）
  arg.locateFile = (p) => base + p;
  // preRun 在 main 之前跑，正好把网络文件写进虚拟文件系统（引擎启动时就要读它）
  arg.preRun = [
    () => {
      try {
        arg.FS_createDataFile("/", NET_NAME, raw, true, true, false);
      } catch (e) {
        post({ type: "status", phase: "error", message: "写入网络文件失败：" + (e && e.message ? e.message : e) });
      }
    },
  ];

  // 注意：不能 await —— UCI 循环会一直挂在等命令上，工厂的 promise 永远不会 resolve
  const p = factory(arg);
  if (p && typeof p.catch === "function") p.catch((e) => status("error", null, "引擎启动失败：" + e));
  mod = arg;

  await waitFor(() => typeof arg.postMessage === "function" && typeof arg.addMessageListener === "function", 20000);
  arg.addMessageListener(onLine);
  arg.postMessage("uci");
  arg.postMessage("setoption name UCI_ShowWDL value true");
  arg.postMessage("isready");
  await new Promise((resolve) => readyWaiters.push(resolve));

  status("ready", 100, "皮卡鱼 WASM 就绪");
  post({ type: "ready", simd });
}

booting = boot().catch((e) => {
  booting = null;
  status("error", null, String((e && e.message) || e));
});

// ---------------------------------------------------------------- 主线程指令
self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.cmd === "init") {
    // 启动在模块加载时已经自动开始，这里只是应答一下
    if (ready) post({ type: "ready" });
    return;
  }
  if (msg.cmd === "go") {
    try {
      if (booting) await booting;
      if (!ready) {
        post({ type: "error", message: "引擎还没就绪" });
        return;
      }
      if (current) finish(null); // 上一盘没等完就来了新的，先收尾
      const lines = Math.max(1, Math.min(8, msg.multipv || 1));
      const go = msg.movetime
        ? "go movetime " + Math.max(50, msg.movetime | 0) + " multipv " + lines
        : "go depth " + Math.max(1, Math.min(30, msg.depth || 10)) + " multipv " + lines;
      const done = new Promise((resolve, reject) => {
        current = { resolve, reject, lines: new Map(), depth: 0, nodes: 0 };
      });
      mod.postMessage("position fen " + msg.fen);
      mod.postMessage("setoption name MultiPV value " + lines);
      mod.postMessage(go);
      const res = await done;
      post(Object.assign({ type: "result", id: msg.id || null }, res));
    } catch (e) {
      post({ type: "error", id: msg.id || null, message: String((e && e.message) || e) });
    }
    return;
  }
  if (msg.cmd === "stop") {
    if (mod) mod.postMessage("stop");
    return;
  }
};
