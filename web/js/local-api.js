// 本地 API Facade：把后端 /api/* 的调用就地接管，全部在浏览器里算
//
// 设计目的（见 docs/plan-static.md）：前端 static/js/app.js 里 1146 行的交互、
// 3D 棋盘、动画、复盘全都不用改，只把 fetch 的出口换成这里。
// 每个方法的入参、返回结构与 app/main.py 完全一致，所以同一份前端既能在
// 有后端的本机跑，也能在纯静态的 Pages 上跑。

import {
  RED, toFen, uciToMove, legalMoves, moveMap, staticEval, parseFen,
} from "../core/rules.js";
import { moveText, movePlain } from "../core/notation.js";
import { explain, explainWithScore } from "../core/explain.js";
import { reviewGame } from "../core/coach.js";
import { chooseMoves } from "../core/ai.js";
import { Game, GAMES, getGame } from "../core/game.js";
import { createEngine, scoreCp } from "../core/engine.js";
import * as store from "../core/store.js";
import {
  LEVEL_NAME as PUZZLE_LEVEL_NAME, getPuzzle, publicList as puzzlePublicList,
} from "../core/puzzles.js";
import { isLoggedIn, remote } from "./account.js";

const VERSION = "0.15.0-local";

// 皮卡鱼（KuihuaFish）WASM：主线程侧只负责排队和回落，计算全在 Worker 里
const engine = createEngine();
if (typeof window !== "undefined") engine.warmup(1200); // 首屏画完再开始下载，别抢带宽

// 对手强度：深度 + 多路候选 + 允许的偏差窗口 + "漏棋"概率
// 入门要真的会漏棋，高级才允许它全力下（深度 16 在浏览器里大约 0.3~1 秒）
const OPPONENT_POLICY = {
  1: { depth: 3, multipv: 8, window: 380, blunder: 0.35 },
  2: { depth: 6, multipv: 6, window: 140, blunder: 0.12 },
  3: { depth: 10, multipv: 3, window: 45, blunder: 0.02 },
  4: { depth: 16, multipv: 1, window: 0, blunder: 0 },
};

function pickFrom(pool) {
  return pool[Math.floor(Math.random() * pool.length)];
}

// 返回引擎选出的着法；引擎不可用/出错/给了怪着时返回 null（调用方回落内置 AI）
async function enginePick(pos, level) {
  const P = OPPONENT_POLICY[level] || OPPONENT_POLICY[2];
  const r = await engine.search({ fen: toFen(pos), depth: P.depth, multipv: P.multipv }, 25000);
  const cands = (r.lines || [])
    .filter((l) => l.pv && l.pv.length)
    .map((l) => ({ uci: l.pv[0], cp: scoreCp(l) }));
  if (!cands.length) return null;

  let pick = cands[0];
  if (P.blunder > 0 && Math.random() < P.blunder) {
    // 「漏棋」：从候选里随便挑一着（跳过最亏的几个，免得看起来像故意送子）
    const pool = cands.slice(1, Math.max(2, cands.length - 1));
    if (pool.length) pick = pickFrom(pool);
  } else if (P.window > 0 && cands.length > 1) {
    const best = cands[0].cp;
    const pool = cands.filter((c) => best - c.cp <= P.window);
    pick = pickFrom(pool) || cands[0];
  }

  const mv = uciToMove(pick.uci);
  // 合法性兜底：引擎的坐标和规则层对不上时宁可不要这一步
  const legal = legalMoves(pos);
  if (!legal.some((m) => m[0] === mv[0] && m[1] === mv[1] && m[2] === mv[2] && m[3] === mv[3])) return null;
  return mv;
}

function attachEngine(g) {
  g.pickMove = async (pos, level) => {
    try {
      const mv = await enginePick(pos, level);
      if (mv) {
        g.ai_engine = "pikafish-wasm";
        return mv;
      }
    } catch (e) {
      // 引擎没就绪/超时，静默回落
    }
    g.ai_engine = "builtin";
    return null;
  };
}

// ---------------------------------------------------------------- 残局闯关
// 通关记录：静态版没有后端数据库，用 localStorage 持久化（换浏览器/清缓存会丢）
const SOLVED_KEY = "xq_solved_puzzles_v1";

function loadSolved() {
  try {
    if (typeof localStorage === "undefined") return new Set();
    const arr = JSON.parse(localStorage.getItem(SOLVED_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

const solvedPuzzles = loadSolved();

function persistSolved() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SOLVED_KEY, JSON.stringify([...solvedPuzzles]));
    }
  } catch (e) { /* 隐私模式等场景写不进就算了，本次会话内仍有效 */ }
}

// 闯关里的黑方是「最强防守」，不吃难度分级：深度 14、只取最优着
function attachPuzzleEngine(g) {
  g.pickMove = async (pos) => {
    try {
      const r = await engine.search({ fen: toFen(pos), depth: 14, multipv: 1 }, 25000);
      const line = (r.lines || [])[0];
      if (line && line.pv && line.pv.length) {
        const mv = uciToMove(line.pv[0]);
        const legal = legalMoves(pos);
        if (legal.some((m) => m[0] === mv[0] && m[1] === mv[1] && m[2] === mv[2] && m[3] === mv[3])) {
          g.ai_engine = "pikafish-wasm";
          return mv;
        }
      }
    } catch (e) {
      // 回落内置 AI
    }
    g.ai_engine = "builtin";
    return null;
  };
}

// 引擎复核「当前红方是否仍有强制杀势」。
// 返回：正数=N 步内可杀（红视角）；0/负数=杀势已丢；undefined=引擎暂不可用（调用方应宽容放行）。
async function redMateIn(pos, depth = 12) {
  let r;
  try {
    r = await engine.search({ fen: toFen(pos), depth, multipv: 1 }, 20000);
  } catch (e) {
    return undefined;
  }
  const line = (r.lines || [])[0];
  if (!line || line.mate == null) return null;
  // UCI 的 mate 是相对「当前行棋方」的，判题点通常轮到红；统一换算成红视角
  return pos.side === RED ? line.mate : -line.mate;
}

// 红方走完并由黑方防守后的闯关判题（对照 app/main.py::_puzzle_judge）。
// 不比对玩家走的是不是标准答案，只看：是否绝杀 / 是否超步数 / 引擎是否还认为有杀。
async function puzzleAfterRed(g) {
  const p = getPuzzle(g.puzzle.id);

  const failReset = (msg) => {
    g.loadFen(p.fen);
    g.puzzle_moves_left = p.mate;
    return {
      ...g.state(),
      puzzle_result: "fail",
      puzzle_msg: msg,
    };
  };

  // 1) 终局：红胜=通关，其余（被反杀/和棋）重置
  if (g.status !== "playing") {
    if (g.status === "red_win") {
      solvedPuzzles.add(p.id);
      persistSolved();
      return {
        ...g.state(),
        puzzle_result: "win",
        puzzle_msg: "通关！" + (g.reason === "将死" ? "绝杀" : g.reason || "绝杀"),
      };
    }
    return failReset("没杀成，题目已重置，再试一次");
  }

  // 2) 轮到黑方：引擎最强防守一步（闯关节奏要快，停顿给短一点）
  if (g.pos.side !== g.player_side) {
    await aiPause(g, -320);
    await g.aiMove();
  }

  if (g.status !== "playing") {
    if (g.status === "red_win") {
      solvedPuzzles.add(p.id);
      persistSolved();
      return {
        ...g.state(),
        puzzle_result: "win",
        puzzle_msg: "通关！" + (g.reason === "将死" ? "绝杀" : g.reason || "绝杀"),
      };
    }
    return failReset("没杀成，题目已重置，再试一次");
  }

  // 3) 步数上限：mate*2+2 手（含黑方防守），超了重置
  if (g.history.length > p.mate * 2 + 2) {
    return failReset("步数已经超了，题目已重置");
  }

  // 4) 引擎复核杀势
  const mateRed = await redMateIn(g.pos);
  if (mateRed === undefined) {
    // 引擎还没就绪/超时：不能误判玩家走错，先放行
    g.puzzle_moves_left = p.mate;
    return {
      ...g.state(),
      puzzle_result: "playing",
      puzzle_msg: "引擎还在加载，先按你的杀法继续",
    };
  }
  if (mateRed === null || mateRed <= 0) {
    return failReset("这一步把杀势走丢了，题目已重置");
  }

  g.puzzle_moves_left = mateRed;
  return {
    ...g.state(),
    puzzle_result: "playing",
    puzzle_msg: `还在杀势上，继续（大约 ${mateRed} 步内要绝杀）`,
  };
}


function advantageText(cp) {
  const a = Math.abs(cp);
  if (a < 50) return "均势";
  const side = cp > 0 ? "红方" : "黑方";
  if (a < 150) return side + "稍占优";
  if (a < 350) return side + "优势明显";
  if (a < 800) return side + "大优";
  return cp > 0 ? "红方胜势" : "黑方胜势";
}

// 对局结束：游客写 localStorage；登录用户同时入库到本机 SQLite。
// 云端失败不能影响对局界面，只在控制台留痕并仍保留本地副本。
async function persistFinished(g) {
  const rec = g.record();
  store.save(rec);
  if (isLoggedIn()) {
    try {
      await remote("POST", "/api/records", rec);
    } catch (e) {
      console.warn("云端棋谱保存失败，已保留本地副本：", e.message);
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("xq-games-changed"));
  }
}

const META = {
  ai: "pikafish",
  engine: {
    running: true,
    engine_found: true,
    name: "皮卡鱼（KuihuaFish）WebAssembly",
    note: "单线程跑在浏览器里，不联网、不传局面",
  },
  levels: [
    { value: 1, label: "入门（深度 3，会漏棋）" },
    { value: 2, label: "初级（深度 6，偶尔失误）" },
    { value: 3, label: "中级（深度 10，比较扎实）" },
    { value: 4, label: "高级（深度 16，全力下）" },
  ],
  hint_levels: [
    { value: 6, label: "快（深度 8，几乎秒回）" },
    { value: 10, label: "标准（深度 12）" },
    { value: 14, label: "深（深度 18，多等一两秒）" },
  ],
  version: VERSION,
};

// 让出一帧，先让界面把"正在思考"画出来再算
const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

// AI 思考停顿（0.14.0）：等差越高停得越久，带一点随机抖动，避免每次都是同一个节奏。
// 目的不是拖慢对局，而是给玩家"对手也在想"的呼吸感，不然秒回很像作弊。
const AI_PAUSE = { 1: 520, 2: 650, 3: 780, 4: 950 };
function aiPause(g, delta) {
  const base = AI_PAUSE[Math.min(4, Math.max(1, Number(g.level) || 2))] || 650;
  const ms = Math.max(220, base + Math.round((Math.random() - 0.5) * 180) + (delta || 0));
  return new Promise((r) => setTimeout(r, ms));
}

const handlers = {
  async "/api/meta"() {
    return META;
  },

  async "/api/new"(body) {
    const side = body.side === "b" ? "b" : "r";
    const level = Math.min(4, Math.max(1, Number(body.level) || 2));
    const g = new Game(side, level);
    GAMES.set(g.id, g);
    attachEngine(g); // 先挂引擎，再让 AI 先走，否则执黑那一步会用内置 AI
    // 玩家执黑时 AI 已经先走了一步，界面要看到那一步（稍停一下，别一闪而过）
    if (side === "b") {
      await aiPause(g, -260);
      await g.aiMove();
    }
    // 玩家执黑时 AI 已经先走了一步，界面要看到那一步
    return g.state();
  },

  async "/api/move"(body) {
    const g = getGame(body.game_id);
    const { src, dst } = body;
    if (!src || !dst || src.length !== 2 || dst.length !== 2) throw new Error("坐标格式错误");
    await yieldFrame();
    g.play([src[0], src[1], dst[0], dst[1]]);

    // 闯关模式：红方一步走完先看结果；还没结束时把黑方防守交给 /api/ai（前端放完动画再要）
    if (g.puzzle) {
      if (g.status !== "playing" || !body.defer) return puzzleAfterRed(g);
      return { ...g.state(), await_ai: true };
    }

    if (g.status !== "playing") {
      await persistFinished(g);
      return g.state();
    }
    if (g.pos.side !== g.player_side) {
      // defer=true：这步先只返回玩家自己的落子，AI 由前端在中央文字动画播完后再请求
      if (body.defer) return { ...g.state(), await_ai: true };
      await aiPause(g);
      await g.aiMove();
      if (g.status !== "playing") await persistFinished(g);
    }
    return g.state();
  },

  // 0.15.0：AI 单独走一步。前端拿到 await_ai 后，等「将军 / 吃」文字动画消失再调这里，
  // 否则将军两个字刚跳出来 AI 已经走完了，看起来像抢着走。
  async "/api/ai"(body) {
    const g = getGame(body.game_id);
    if (g.status !== "playing" || g.pos.side === g.player_side) return g.state();
    // quick：刚播过动画，停顿已经由动画本身提供了，这里只留一点点呼吸
    await aiPause(g, body.quick ? -380 : 0);
    await g.aiMove();
    if (g.puzzle) return puzzleAfterRed(g);
    if (g.status !== "playing") await persistFinished(g);
    return g.state();
  },

  async "/api/undo"(body) {
    const g = getGame(body.game_id);
    g.undo();
    return g.state();
  },

  async "/api/resign"(body) {
    const g = getGame(body.game_id);
    g.resign();
    await persistFinished(g);
    return g.state();
  },

  async "/api/eval"(body) {
    const g = getGame(body.game_id);
    if (g.status === "red_win")
      return { winrate: 100.0, cp: 3000, best_text: null, source: "result", advantage: "红方胜" };
    if (g.status === "black_win")
      return { winrate: 0.0, cp: -3000, best_text: null, source: "result", advantage: "黑方胜" };
    if (g.status === "draw")
      return { winrate: 50.0, cp: 0, best_text: null, source: "result", advantage: "和棋" };

    await yieldFrame();
    const pos = g.pos;
    // 胜率仍用「子力 + 位置」的快速估算：皮卡鱼的 cp 在象棋里尺度偏大（开局就 +400 上下），
    // 直接套 logistic 会一路显示"红方必胜"，所以这里只借它的"最佳着法"做讲棋
    const cp = Math.max(-3000, Math.min(3000, Math.round(staticEval(pos.board, RED))));
    let winrate = 50.0 * (1.0 + Math.tanh(cp / 600.0));
    winrate = Math.max(0, Math.min(100, Math.round(winrate * 10) / 10));

    let bestText = null;
    let bestWhy = null;
    let engineCp = null;
    let source = "static";
    try {
      const r = await engine.search({ fen: toFen(pos), depth: 12, multipv: 1 }, 12000);
      const line = (r.lines || [])[0];
      if (line && line.pv && line.pv.length) {
        const mv = uciToMove(line.pv[0]);
        bestText = moveText(pos.board, mv);
        bestWhy = explain(pos.board, mv);
        engineCp = scoreCp(line);
        source = "pikafish";
      }
    } catch (e) {
      // 引擎没就绪就用内置 AI 的建议
    }
    if (!bestText) {
      try {
        const ranked = chooseMoves(pos, 2, 1);
        if (ranked.length) {
          const mv = ranked[0].move;
          bestText = moveText(pos.board, mv);
          bestWhy = explain(pos.board, mv);
        }
      } catch (e) {
        bestText = null;
      }
    }

    return {
      winrate,
      cp,
      best_text: bestText,
      best_why: bestWhy,
      source,
      advantage: advantageText(cp),
      wdl: null,
      engine_cp: engineCp,
    };
  },

  async "/api/hint"(body) {
    const g = getGame(body.game_id);
    if (g.status !== "playing") throw new Error("对局已结束");
    const pos = g.pos;
    if (!legalMoves(pos).length) return { hints: [] };

    // 「求助算多深」直接对应引擎深度：6→8 / 10→12 / 14→18
    const depth = Math.max(4, Math.min(18, Number(body.depth) || 10));

    await yieldFrame();
    let ranked = [];
    try {
      const r = await engine.search({ fen: toFen(pos), depth, multipv: 3 }, 30000);
      ranked = (r.lines || [])
        .filter((l) => l.pv && l.pv.length)
        .map((l) => ({ move: uciToMove(l.pv[0]), cp: scoreCp(l) }));
    } catch (e) {
      ranked = [];
    }
    // 引擎不可用就回落内置 AI 的候选
    if (!ranked.length) ranked = chooseMoves(pos, depth <= 6 ? 2 : depth <= 10 ? 3 : 4, 3);
    if (!ranked.length) return { hints: [] };

    const hints = ranked.map((item, i) => ({
      src: [item.move[0], item.move[1]],
      dst: [item.move[2], item.move[3]],
      text: moveText(pos.board, item.move),
      plain: movePlain(pos.board, item.move),
      rank: i,
      cp: item.cp,
      why: explainWithScore(
        pos.board,
        item.move,
        ranked[0] ? ranked[0].cp : null,
        ranked[1] ? ranked[1].cp : null
      ),
    }));
    return { hints, best: 0, depth };
  },

  async "/api/review"(body) {
    const g = getGame(body.game_id);
    if (!g.history.length) throw new Error("还没有走过棋");
    await yieldFrame();
    return reviewGame(g);
  },

  async "/api/games"() {
    if (isLoggedIn()) {
      const data = await remote("GET", "/api/records");
      return { games: data.records || [] };
    }
    return { games: store.listGames() };
  },

  // 删除棋谱：登录走后端 DELETE，游客删 localStorage
  async "/api/games/delete"(body) {
    const id = body && body.id;
    if (!id) throw new Error("缺少棋谱 id");
    if (isLoggedIn()) {
      await remote("DELETE", "/api/records/" + encodeURIComponent(id));
    } else {
      store.remove(id);
    }
    return { ok: true };
  },

  async "/api/puzzle/list"() {
    return {
      puzzles: puzzlePublicList(),
      solved: [...solvedPuzzles],
      levels: Object.keys(PUZZLE_LEVEL_NAME)
        .sort()
        .map((v) => ({ value: Number(v), label: PUZZLE_LEVEL_NAME[v] })),
    };
  },

  async "/api/puzzle/start"(body) {
    const p = getPuzzle(body.id);
    if (!p) throw new Error("没有这道题");
    // 闯关固定玩家执红、黑方由最强引擎防守；level=4 仅用于内置 AI 回落
    const g = new Game("r", 4, p.fen);
    GAMES.set(g.id, g);
    g.puzzle = {
      id: p.id, name: p.name, level: p.level, mate: p.mate, tip: p.tip,
    };
    g.puzzle_moves_left = p.mate;
    attachPuzzleEngine(g);
    return g.state();
  },

  async "/api/puzzle/hint"(body) {
    const g = getGame(body.game_id);
    if (!g.puzzle) throw new Error("当前不是闯关模式");
    const p = getPuzzle(g.puzzle.id);
    const start = parseFen(p.fen);
    const mv = uciToMove(p.solution);
    return {
      tip: p.tip,
      move: moveText(start.board, mv),
      plain: movePlain(start.board, mv),
      src: [mv[0], mv[1]],
      dst: [mv[2], mv[3]],
      mate: p.mate,
    };
  },
};

function pathOf(path) {
  // 支持带查询串的写法
  return String(path).split("?")[0];
}

const local = {
  async handle(path, body) {
    const p = pathOf(path);
    const fn = handlers[p];
    if (fn) return fn(body || {});

    // /api/games/{id} 详情：登录用户读数据库，游客读 localStorage
    if (p.startsWith("/api/games/")) {
      const id = decodeURIComponent(p.slice("/api/games/".length));
      if (isLoggedIn()) {
        return remote("GET", "/api/records/" + encodeURIComponent(id));
      }
      return store.load(id);
    }

    throw new Error("当前模式暂不支持：" + p);
  },
  async get(path) {
    return local.handle(path, {});
  },
  // 给页面用的引擎状态（app.js 通过 window.XQ_LOCAL.engine 读进度）
  engine,
  engineStatus() {
    return engine.info;
  },
  parseFen,
  toFen,
  uciToMove,
  moveMap,
  RED,
  GAMES,
  Game,
};

if (typeof window !== "undefined") window.XQ_LOCAL = local;
export default local;
