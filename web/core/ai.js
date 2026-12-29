// 兜底 AI（对照 app/ai_builtin.py）：Alpha-Beta + 吃子静止搜索
//
// 关键实现点照搬 Python 版：
// 1. 迭代加深：每层搜完才更新结果，超时回退上一层，保证"时间够就一定更强"；
// 2. 静止搜索（quiescence）：叶子节点继续把吃子算完，避免"炮打马被回吃"这种短视；
// 3. 根节点全窗口：保证每步评分可信。
//
// 与后端版唯一的差别在"时间预算"：静态版跑在浏览器主线程里，预算调小（否则整个页面卡住），
// 真正提速等 M3 接 WASM 皮卡鱼 + Web Worker 之后再谈。

import {
  genPseudo, applyMove, legalMoves, staticEval, opp, PIECE_VALUE,
} from "./rules.js";

const INF = 1e9;
const MATE = 100000;

// level: [最大深度, 时间预算毫秒, 随机扰动分值]
const LEVELS = {
  1: [1, 250, 200],
  2: [2, 550, 60],
  3: [3, 950, 20],
  4: [4, 1600, 0],
};

function orderedMoves(board, side) {
  const scored = [];
  for (const mv of genPseudo(board, side)) {
    const victim = board[mv[2]][mv[3]];
    const gain = victim ? PIECE_VALUE[victim.toUpperCase()] || 0 : 0;
    scored.push([gain, mv]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.map((x) => x[1]);
}

function captures(board, side) {
  return orderedMoves(board, side).filter((mv) => board[mv[2]][mv[3]]);
}

function quiesce(board, side, alpha, beta, ply, deadline, qdepth = 3) {
  const stand = staticEval(board, side);
  if (qdepth <= 0 || performance.now() > deadline) return stand;
  if (stand >= beta) return stand;
  if (stand > alpha) alpha = stand;

  for (const mv of captures(board, side)) {
    const { board: nb, cap } = applyMove(board, mv);
    if (cap && cap.toUpperCase() === "K") return MATE - ply;
    const val = -quiesce(nb, opp(side), -beta, -alpha, ply + 1, deadline, qdepth - 1);
    if (val > alpha) {
      alpha = val;
      if (alpha >= beta) break;
    }
  }
  return alpha;
}

function search(board, side, depth, alpha, beta, ply, deadline) {
  if (performance.now() > deadline) return quiesce(board, side, alpha, beta, ply, deadline, 1);
  if (depth <= 0) return quiesce(board, side, alpha, beta, ply, deadline, 3);

  const moves = orderedMoves(board, side);
  if (!moves.length) return -MATE + ply; // 无子可动

  let best = -INF;
  for (const mv of moves) {
    const { board: nb, cap } = applyMove(board, mv);
    if (cap && cap.toUpperCase() === "K") return MATE - ply; // 吃掉老将 = 赢
    const val = -search(nb, opp(side), depth - 1, -beta, -alpha, ply + 1, deadline);
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function pickRandom(arr) {
  if (!arr.length) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

// 内部：返回按分值从高到低排序的 [{val, move}]（根节点每个着法都算一遍，供求助取前 N）
function rankRootMoves(pos, level) {
  const [depthMax, budget, noise] = LEVELS[level] || LEVELS[2];
  const deadline = performance.now() + budget;
  const legal = legalMoves(pos);
  if (!legal.length) return [];

  const { board, side } = pos;
  const legalKey = new Set(legal.map((m) => m.join(",")));
  let ordered = orderedMoves(board, side).filter((mv) => legalKey.has(mv.join(",")));

  let lastComplete = null;
  // 时间不够时，至少把已经算完的那几着留住——
  // 否则第 1 层都没算完就退化成"按吃子排序的第一个"，开局会给出「炮八进七」这种怪着
  let lastPartial = null;
  for (let depth = 1; depth <= depthMax; depth++) {
    if (performance.now() > deadline && depth > 1) break;
    const scored = [];
    let alpha = -INF;
    let complete = true;
    for (const mv of ordered) {
      if (performance.now() > deadline && scored.length > 0) {
        complete = false;
        break;
      }
      const { board: nb, cap } = applyMove(board, mv);
      if (cap && cap.toUpperCase() === "K") return [{ val: MATE, move: mv }];
      const val = -search(nb, opp(side), depth - 1, -INF, -alpha, 1, deadline);
      scored.push({ val, move: mv });
      if (val > alpha) alpha = val;
    }
    if (scored.length) lastPartial = scored;
    if (!complete) break;
    lastComplete = scored;
    // 下一层优先搜上一层的高分着法（PV 优先），显著提速
    ordered = scored.slice().sort((a, b) => b.val - a.val).map((s) => s.move);
  }

  const scored = lastComplete || lastPartial || ordered.map((mv) => ({ val: 0, move: mv }));
  scored.sort((a, b) => b.val - a.val);
  // 难度扰动：跟最佳分差在 noise 以内的着法里随机挑（入门才"会漏棋"）
  if (noise > 0) {
    const top = scored[0].val;
    const pool = scored.filter((s) => top - s.val <= noise);
    const chosen = pickRandom(pool) || scored[0];
    const rest = scored.filter((s) => s !== chosen);
    return [chosen, ...rest];
  }
  return scored;
}

// 返回 [fr, fc, tr, tc]；无合法走法时返回 null
export function chooseMove(pos, level = 2) {
  const ranked = rankRootMoves(pos, level);
  return ranked.length ? ranked[0].move : null;
}

// 求助：返回最多 count 个候选 [{move, cp}]，第 0 个最推荐
// 静态版没有 MultiPV，用"根节点逐个着法全窗口算分"来代替，取前 count 个
export function chooseMoves(pos, level = 3, count = 3) {
  const ranked = rankRootMoves(pos, level);
  return ranked.slice(0, count).map((s) => ({
    move: s.move,
    // 内部分值直接当"厘分"用（车 900、马 400 这种量级，和皮卡西的分值可比）
    cp: Math.max(-3000, Math.min(3000, Math.round(s.val))),
  }));
}
