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
import { Game, GAMES, newGame, getGame } from "../core/game.js";
import * as store from "../core/store.js";

const VERSION = "0.10.0-static";

function advantageText(cp) {
  const a = Math.abs(cp);
  if (a < 50) return "均势";
  const side = cp > 0 ? "红方" : "黑方";
  if (a < 150) return side + "稍占优";
  if (a < 350) return side + "优势明显";
  if (a < 800) return side + "大优";
  return cp > 0 ? "红方胜势" : "黑方胜势";
}

const META = {
  ai: "builtin",
  engine: { running: false, engine_found: false, engine_path: null, note: "静态版：浏览器内引擎，WASM 版接入中" },
  levels: [
    { value: 1, label: "入门（会漏棋，适合练手）" },
    { value: 2, label: "初级（偶尔失误）" },
    { value: 3, label: "中级（比较扎实）" },
    { value: 4, label: "高级（全力下，思考较久）" },
  ],
  hint_levels: [
    { value: 6, label: "快（几乎秒回，看个大概）" },
    { value: 10, label: "标准（默认）" },
    { value: 14, label: "深（多等一两秒，更准）" },
  ],
  version: VERSION,
};

// 让出一帧，先让界面把"正在思考"画出来再算
const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

const handlers = {
  async "/api/meta"() {
    return META;
  },

  async "/api/new"(body) {
    const side = body.side === "b" ? "b" : "r";
    const level = Math.min(4, Math.max(1, Number(body.level) || 2));
    const g = await newGame(side, level);
    // 玩家执黑时 AI 已经先走了一步，界面要看到那一步
    return g.state();
  },

  async "/api/move"(body) {
    const g = getGame(body.game_id);
    const { src, dst } = body;
    if (!src || !dst || src.length !== 2 || dst.length !== 2) throw new Error("坐标格式错误");
    await yieldFrame();
    g.play([src[0], src[1], dst[0], dst[1]]);
    if (g.status === "playing" && g.pos.side !== g.player_side) await g.aiMove();
    if (g.status !== "playing") store.save(g.record());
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
    store.save(g.record());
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
    const cp = Math.max(-3000, Math.min(3000, Math.round(staticEval(pos.board, RED))));
    let winrate = 50.0 * (1.0 + Math.tanh(cp / 600.0));
    winrate = Math.max(0, Math.min(100, Math.round(winrate * 10) / 10));

    let bestText = null;
    let bestWhy = null;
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

    return {
      winrate,
      cp,
      best_text: bestText,
      best_why: bestWhy,
      source: "static",
      advantage: advantageText(cp),
      wdl: null,
    };
  },

  async "/api/hint"(body) {
    const g = getGame(body.game_id);
    if (g.status !== "playing") throw new Error("对局已结束");
    const pos = g.pos;
    if (!legalMoves(pos).length) return { hints: [] };

    // 「求助算多深」映射成搜索档次：6 快 / 10 标准 / 14 深（后端是 UCI 深度，这里用预算档）
    const depth = Math.max(4, Math.min(18, Number(body.depth) || 10));
    const level = depth <= 6 ? 2 : depth <= 10 ? 3 : 4;

    await yieldFrame();
    let ranked = chooseMoves(pos, level, 3);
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
    return { games: store.listGames() };
  },

  async "/api/puzzle/list"() {
    // 静态版 M2 只上线对弈页，题库（杀法训练）在 M4 才迁过来
    return { puzzles: [], solved: [], levels: [], note: "静态版正在迁题库" };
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
    if (!fn) throw new Error("静态版暂不支持：" + p);
    return fn(body || {});
  },
  async get(path) {
    return local.handle(path, {});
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
