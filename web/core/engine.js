// 皮卡鱼（KuihuaFish）WASM 引擎的浏览器端封装（主线程侧）
//
// 职责：
// 1. 懒加载：第一次要算棋时才起 Worker，不拖慢首页首屏；
// 2. 排队：多个请求（胜率条、求助、AI 应手）串行进引擎，避免互相踩；
// 3. 失败兜底：引擎没就绪 / 出错 / 超时，调用方一律回落到 core/ai.js 的内置 AI。
//
// 用法：
//   const engine = createEngine();
//   engine.onStatus(fn);            // {phase, progress, message, ready}
//   await engine.ready();           // 等到就绪（可传超时）
//   const r = await engine.search({ fen, depth: 12, multipv: 3 });
//   // r = { best, lines: [{multipv, cp, mate, wdl, depth, pv}], depth, nodes }

const WORKER_URL = new URL("../js/engine-worker.js", import.meta.url);

export function createEngine() {
  let worker = null;
  let phase = "idle";     // idle | download | decompress | boot | ready | error
  let progress = null;
  let message = "";
  let simd = null;
  let err = null;
  let seq = 0;
  const listeners = new Set();
  const pending = new Map(); // id -> {resolve, reject, timer}
  let readyPromise = null;
  let resolveReady = null;
  let queueTail = Promise.resolve();

  const snapshot = () => ({ phase, progress, message, simd, ready: phase === "ready", error: err });

  function emit() {
    const snap = snapshot();
    for (const fn of listeners) {
      try { fn(snap); } catch (e) { /* 监听器自己炸了不影响引擎 */ }
    }
    if (typeof window !== "undefined") {
      try { window.dispatchEvent(new CustomEvent("xq-engine", { detail: snap })); } catch (e) { /* ignore */ }
    }
  }

  function setStatus(p, pct, msg) {
    phase = p;
    progress = pct == null ? null : pct;
    if (msg) message = msg;
    emit();
  }

  function fail(e) {
    err = String((e && e.message) || e);
    setStatus("error", null, err);
    readyPromise = null;
    resolveReady = null;
    for (const [, job] of pending) {
      clearTimeout(job.timer);
      job.reject(new Error(err));
    }
    pending.clear();
  }

  function start() {
    if (worker) return;
    phase = "download";
    progress = 0;
    message = "准备加载引擎";
    readyPromise = new Promise((resolve) => { resolveReady = resolve; });
    emit();
    try {
      worker = new Worker(WORKER_URL);
    } catch (e) {
      fail(e);
      return;
    }
    worker.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.type === "status") {
        if (m.phase === "error") {
          fail(m.message || "引擎启动失败");
          return;
        }
        setStatus(m.phase, m.progress, m.message);
        if (m.phase === "ready" && resolveReady) {
          resolveReady(snapshot());
          resolveReady = null;
        }
        return;
      }
      if (m.type === "ready") {
        simd = m.simd === true;
        // simd 是「ready」消息才带的，到达时可能已经发过 status=ready，这里必须再播一次
        if (phase !== "ready") setStatus("ready", 100, "皮卡鱼 WASM 就绪");
        else emit();
        if (resolveReady) {
          resolveReady(snapshot());
          resolveReady = null;
        }
        return;
      }
      if (m.type === "result" || m.type === "error") {
        const job = pending.get(m.id);
        if (!job) return;
        pending.delete(m.id);
        clearTimeout(job.timer);
        if (m.type === "error") job.reject(new Error(m.message || "引擎报错"));
        else job.resolve(m);
      }
    };
    worker.onerror = (e) => {
      fail(e && e.message ? e.message : "Worker 异常");
    };
    worker.postMessage({ cmd: "init" });
  }

  function waitReady(ms) {
    // 等到引擎就绪：ready -> true，error/超时 -> false（调用方自己回落内置 AI）
    return new Promise((resolve) => {
      if (phase === "ready") return resolve(true);
      if (phase === "error") return resolve(false);
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        listeners.delete(listener);
        resolve(ok);
      };
      const listener = (snap) => {
        if (snap.ready) finish(true);
        else if (snap.phase === "error") finish(false);
      };
      listeners.add(listener);
      const timer = setTimeout(() => finish(phase === "ready"), ms == null ? 8000 : ms);
      start();
    });
  }

  function request(payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = "s" + ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        try { worker.postMessage({ cmd: "stop" }); } catch (e) { /* ignore */ }
        reject(new Error("引擎搜索超时"));
      }, timeoutMs || 20000);
      pending.set(id, { resolve, reject, timer });
      worker.postMessage(Object.assign({ cmd: "go", id }, payload));
    });
  }

  const api = {
    get phase() { return phase; },
    get ready() { return phase === "ready"; },
    get info() { return snapshot(); },
    onStatus(fn) {
      listeners.add(fn);
      fn(snapshot());
      return () => listeners.delete(fn);
    },
    // 预热：页面空闲时先把引擎拉起来（不阻塞首屏）
    warmup(delay = 1200) {
      if (worker) return;
      setTimeout(() => start(), delay);
    },
    ready(ms) {
      start();
      return waitReady(ms);
    },
    // 搜索：串行排队，保证同一时刻只有一盘在算
    // 就绪最多等 15 秒（首次打开要下 4.7MB 网络，CDN 顺利时 13 秒、缓存命中时 1 秒内）——
    // 再久就回落内置 AI，别让"AI 思考中"一直转圈
    search(payload, timeoutMs) {
      const run = queueTail.then(async () => {
        start();
        const ok = await waitReady(15000);
        if (!ok) throw new Error("引擎不可用");
        return request(payload, timeoutMs);
      });
      queueTail = run.catch(() => {});
      return run;
    },
    stop() {
      if (worker) {
        try { worker.postMessage({ cmd: "stop" }); } catch (e) { /* ignore */ }
      }
    },
    terminate() {
      if (!worker) return;
      try { worker.terminate(); } catch (e) { /* ignore */ }
      worker = null;
      phase = "idle";
      emit();
    },
  };

  return api;
}

// 分数换算成"厘分"（看棋力强弱用的统一口径；将死给到 ±3000 之外的哨兵值）
export function scoreCp(line) {
  if (!line) return 0;
  if (line.mate != null && line.mate !== 0) {
    const sign = line.mate > 0 ? 1 : -1;
    return sign * (3000 + Math.min(50, Math.abs(line.mate)));
  }
  return line.cp == null ? 0 : line.cp;
}

// WDL（引擎是"走棋方视角的千分比"）换成红方期望得分 0~100
export function wdlToRedWinrate(wdl, side) {
  if (!wdl || wdl.length !== 3) return null;
  const [w, d, l] = wdl;
  const total = w + d + l || 1;
  let score = (w + d / 2) / total; // 走棋方视角
  if (side !== "r") score = 1 - score;
  return Math.max(0, Math.min(100, Math.round(score * 1000) / 10));
}
