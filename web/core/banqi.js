// 翻棋（暗棋 / 翻翻棋）规则与 AI —— 纯逻辑，不碰 DOM，方便 node 单测
//
// 棋盘 4 行 × 8 列 = 32 格，开局 32 枚棋子全部背面朝上随机铺满。
// 走法：
//   - 翻子：翻一枚未翻开的棋子，翻开后归「翻的人」所有
//   - 走子：所有棋子都只能横竖走 1 格；炮是例外，照车一样直线走任意格
// 吃子（按大小，同级不能吃）：将 > 士 > 象 > 车 > 马 > 炮 > 兵，兵可以吃将，将不能吃兵
//   - 炮吃子必须隔一个子（炮架），且按大小只能吃到「兵/卒」
// 胜负：吃掉对方的老将 / 帅 即胜；轮到自己却一步都走不了（翻子也没有）也算负。

export const ROWS = 4;
export const COLS = 8;
export const CELLS = ROWS * COLS;

// 1 兵/卒, 2 炮, 3 马, 4 车, 5 象/相, 6 士/仕, 7 将/帅
export const RANK_NAME = {
  r: { 1: "兵", 2: "炮", 3: "马", 4: "车", 5: "相", 6: "仕", 7: "帅" },
  b: { 1: "卒", 2: "炮", 3: "马", 4: "车", 5: "象", 6: "士", 7: "将" },
};
export const RANK_LABEL = {
  1: "兵/卒", 2: "炮", 3: "马", 4: "车", 5: "象/相", 6: "士/仕", 7: "将/帅",
};
export const VALUE = { 1: 1, 2: 2.2, 3: 4, 4: 6.5, 5: 5.5, 6: 5.5, 7: 100 };
export const SIDE_NAME = { red: "红", black: "黑" };
export const other = (side) => (side === "red" ? "black" : "red");
export const idx2rc = (i) => [Math.floor(i / COLS), i % COLS];
export const rc2idx = (r, c) => r * COLS + c;

// 32 枚棋子（红黑各一套，各 16 枚）
const SET_COUNTS = { 7: 1, 6: 2, 5: 2, 4: 2, 3: 2, 2: 2, 1: 5 };

function piecePool() {
  const pool = [];
  for (const kind of ["r", "b"]) {
    for (const rank of Object.keys(SET_COUNTS)) {
      for (let i = 0; i < SET_COUNTS[rank]; i += 1) {
        pool.push({ rank: Number(rank), kind, owner: null, hidden: true });
      }
    }
  }
  return pool;                       // 32 枚
}

// 可复现的随机（同一个 seed 出同一盘）
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame(seed = Date.now()) {
  const rand = mulberry32(seed);
  const pool = piecePool();
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return {
    seed,
    cells: pool,                     // 32 格，每格一枚背面朝上的棋子
    turn: "red",                     // 你先走
    moves: [],                       // 走子记录（用于悔棋 / 显示）
    winner: null,                    // null | "red" | "black"
    reason: "",                      // 结束原因
    last: null,                      // 上一步 {action, capture, flip}
  };
}

export function cloneGame(g) {
  return {
    seed: g.seed,
    cells: g.cells.map((p) => (p ? { ...p } : null)),
    turn: g.turn,
    moves: g.moves.slice(),
    winner: g.winner,
    reason: g.reason,
    last: g.last ? { ...g.last } : null,
  };
}

export function canCapture(attRank, defRank) {
  return allowedCapture(attRank, defRank);
}

// 真正的吃子判定（上面那个导出函数给单测用，这里保留显式规则，好读）
export function allowedCapture(attRank, defRank) {
  if (attRank === 1) return defRank === 7;               // 兵吃将
  if (attRank === 7 && defRank === 1) return false;      // 将不能吃兵
  return attRank > defRank;                             // 同级不能吃
}

export function isHidden(g, i) {
  const p = g.cells[i];
  return !!p && p.hidden;
}

export function ownerOf(g, i) {
  const p = g.cells[i];
  return p && !p.hidden ? p.owner : null;
}

// 炮的直线走法：空位可走；吃子必须隔一个子，且第一个被隔到的敌子要能吃
function cannonActions(g, from, side, out) {
  const [r0, c0] = idx2rc(from);
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (const [dr, dc] of dirs) {
    let r = r0 + dr;
    let c = c0 + dc;
    let screen = false;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
      const i = rc2idx(r, c);
      const p = g.cells[i];
      if (!screen) {
        if (!p) out.push({ type: "move", from, to: i, cannon: false });
        else screen = true;                 // 遇到第一个子当炮架
      } else if (p) {
        // 隔一个子之后遇到的第一个子：是敌子、已翻开、且大小能压才可吃
        if (!p.hidden && p.owner !== side && allowedCapture(2, p.rank)) {
          out.push({ type: "move", from, to: i, cannon: true, capture: true });
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }
}

export function legalActions(g, side = g.turn) {
  if (g.winner) return [];
  const out = [];
  for (let i = 0; i < CELLS; i += 1) {
    const p = g.cells[i];
    if (p && p.hidden) out.push({ type: "flip", idx: i });
  }
  for (let i = 0; i < CELLS; i += 1) {
    const p = g.cells[i];
    if (!p || p.hidden || p.owner !== side) continue;
    if (p.rank === 2) {
      cannonActions(g, i, side, out);
      continue;
    }
    const [r0, c0] = idx2rc(i);
    for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
      const j = rc2idx(r, c);
      const q = g.cells[j];
      if (!q) out.push({ type: "move", from: i, to: j });
      else if (!q.hidden && q.owner !== side && allowedCapture(p.rank, q.rank)) {
        out.push({ type: "move", from: i, to: j, capture: true });
      }
    }
  }
  return out;
}

export function applyAction(g0, action) {
  const g = cloneGame(g0);
  const side = g.turn;
  if (action.type === "flip") {
    const p = g.cells[action.idx];
    if (!p || !p.hidden) throw new Error("这个位置没有可翻的棋子");
    p.hidden = false;
    p.owner = side;
    g.last = { action: { ...action }, flip: { ...p } };
  } else {
    const p = g.cells[action.from];
    if (!p || p.hidden || p.owner !== side) throw new Error("这不是你的棋子");
    const target = g.cells[action.to];
    if (target && (target.hidden || target.owner === side)) throw new Error("不能走到这个格子");
    let captured = null;
    if (target) {
      if (!allowedCapture(p.rank, target.rank)) throw new Error("这颗子吃不掉对方");
      captured = { ...target };
      g.cells[action.to] = null;
    }
    g.cells[action.to] = p;
    g.cells[action.from] = null;
    g.last = { action: { ...action }, capture: captured, piece: { ...p } };
  }
  g.moves.push({ side, action: { ...action } });

  // 吃掉对方老将 -> 立刻结束
  const lastCap = g.last && g.last.capture;
  if (lastCap && lastCap.rank === 7) {
    g.winner = side;
    g.reason = "吃将";
    return g;
  }
  g.turn = other(side);
  if (legalActions(g, g.turn).length === 0) {
    // 对方一步也走不了（子全翻完且无路可走）→ 判对方负
    g.winner = side;
    g.reason = "对方无子可动";
  }
  return g;
}

export function material(g, side) {
  let sum = 0;
  for (const p of g.cells) {
    if (p && !p.hidden && p.owner === side) sum += VALUE[p.rank];
  }
  return sum;
}

export function hiddenCount(g) {
  let n = 0;
  for (const p of g.cells) if (p && p.hidden) n += 1;
  return n;
}

// 棋盘权重：边角更安全，中路更容易被夹击
function placeBonus(r, c) {
  const edgeR = r === 0 || r === ROWS - 1 ? 0.25 : 0;
  const edgeC = c === 0 || c === COLS - 1 ? 0.25 : 0;
  return edgeR + edgeC;
}

function evaluate(g, side) {
  if (g.winner) return g.winner === side ? 1e6 : -1e6;
  let score = material(g, side) - material(g, other(side));
  // 机动性：能走的路多一点总没坏处
  const mine = legalActions(g, side).filter((a) => a.type === "move").length;
  const theirs = legalActions(g, other(side)).filter((a) => a.type === "move").length;
  score += 0.08 * (mine - theirs);
  // 己方将帅周围有对方子贴身：危险
  for (let i = 0; i < CELLS; i += 1) {
    const p = g.cells[i];
    if (!p || p.hidden) continue;
    if (p.owner === side && p.rank === 7) {
      const [r0, c0] = idx2rc(i);
      for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
        const q = g.cells[rc2idx(r, c)];
        if (q && !q.hidden && q.owner !== side && allowedCapture(q.rank, 7)) score -= 3;
      }
    }
  }
  return score;
}

// 走一步（AI 用），返回新状态；不做合法性校验以外的额外工作
function search(g, side, depth, alpha, beta) {
  if (g.winner || depth <= 0) return evaluate(g, side);
  const actions = legalActions(g, side).filter((a) => a.type === "move");
  // 没有可走的子就只能翻子（翻子不进搜索，按估计值处理）
  if (!actions.length) return evaluate(g, side);
  actions.sort((a, b) => (b.capture ? 1 : 0) - (a.capture ? 1 : 0));
  let best = -Infinity;
  for (const a of actions) {
    const ng = applyAction(g, a);
    const v = -search(ng, other(side), depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// 翻子价值估计：翻出来归自己，但身份未知（AI 不许偷看）
function flipScore(g, idx, side) {
  const [r, c] = idx2rc(idx);
  let s = 2.6;                                  // 白得一颗子的期望
  s += placeBonus(r, c);                        // 边角更稳
  // 周围有对方强子：翻出来容易被吃，稍微扣分
  for (let i = 0; i < CELLS; i += 1) {
    const p = g.cells[i];
    if (!p || p.hidden || p.owner === side) continue;
    const [r2, c2] = idx2rc(i);
    if (Math.abs(r2 - r) + Math.abs(c2 - c) <= 1) {
      s -= Math.min(1.5, VALUE[p.rank] * 0.15);
    }
  }
  return s;
}

// 选一步：level 1 = 只看眼前，level 2 = 看两步，level 3 = 看三步
export function chooseAction(g, side = g.turn, level = 2, rand = Math.random) {
  const actions = legalActions(g, side);
  if (!actions.length) return null;
  const moves = actions.filter((a) => a.type === "move");
  const flips = actions.filter((a) => a.type === "flip");
  let best = null;
  let bestScore = -Infinity;

  for (const a of moves) {
    const ng = applyAction(g, a);
    let score;
    if (level <= 1) {
      score = evaluate(ng, side) + (a.capture ? 0.5 : 0);
    } else {
      const depth = level >= 3 ? 4 : 2;
      score = -search(ng, other(side), depth, -Infinity, Infinity);
    }
    score += rand() * 0.05;                     // 同分随机，避免每盘一模一样
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }

  for (const a of flips) {
    const s = flipScore(g, a.idx, side) + rand() * 0.05;
    if (s > bestScore) {
      bestScore = s;
      best = a;
    }
  }
  return best || actions[0];
}

export function describeAction(g, action) {
  if (action.type === "flip") {
    const p = g.cells[action.idx];
    const [r, c] = idx2rc(action.idx);
    return "翻开第 " + (r + 1) + " 行第 " + (c + 1) + " 列，是" +
      RANK_NAME[p.kind][p.rank] + "（归翻子方）";
  }
  const p = g.cells[action.from];
  const from = idx2rc(action.from);
  const to = idx2rc(action.to);
  return RANK_NAME[p.kind][p.rank] + " " + (from[0] + 1) + "," + (from[1] + 1) +
    " → " + (to[0] + 1) + "," + (to[1] + 1) + (action.capture ? "（吃）" : "");
}
