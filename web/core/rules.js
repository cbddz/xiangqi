// 中国象棋规则引擎（纯静态版的 JS 移植，对照 app/rules.py 一行行翻）
//
// 坐标约定与后端完全一致：(row, col)，row 0 在顶端（黑方底线），row 9 在底端（红方底线）。
// FEN 用标准象棋 FEN：大写=红方，小写=黑方，走子方 w=红 / b=黑。
// UCI 坐标：文件 a-i 从左到右，横线 0-9 从红方底线往上，故 row = 9 - rank。

export const START_FEN =
  "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1";

export const RED = "r";
export const BLACK = "b";

export const ROWS = 10;
export const COLS = 9;

export const PIECE_VALUE = { K: 6000, R: 900, C: 450, N: 400, B: 200, A: 200, P: 100 };

export const PIECE_NAME = { K: "将帅", A: "士仕", B: "象相", N: "马", R: "车", C: "炮", P: "兵卒" };

export function colorOf(ch) {
  return ch === ch.toUpperCase() ? RED : BLACK;
}

export function opp(color) {
  return color === RED ? BLACK : RED;
}

export function inside(r, c) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

export function inPalace(r, c, color) {
  if (c < 3 || c > 5) return false;
  return color === RED ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
}

export function inOwnHalf(r, color) {
  return color === RED ? r >= 5 : r <= 4;
}

export function emptyBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
}

// ------------------------------------------------------------------ FEN
export function parseFen(fen) {
  const parts = String(fen).trim().split(/\s+/);
  const board = [];
  for (const rowText of parts[0].split("/")) {
    const line = [];
    for (const ch of rowText) {
      if (/[0-9]/.test(ch)) {
        for (let i = 0; i < Number(ch); i++) line.push(null);
      } else {
        line.push(ch);
      }
    }
    if (line.length !== COLS) throw new Error("FEN 行宽错误: " + rowText);
    board.push(line);
  }
  if (board.length !== ROWS) throw new Error("FEN 行数错误");
  const side = parts[1] === "w" ? RED : BLACK;
  const nums = parts.slice(2).filter((p) => /^-?\d+$/.test(p));
  return {
    board,
    side,
    halfmove: nums.length > 0 ? Number(nums[0]) : 0,
    fullmove: nums.length > 1 ? Number(nums[1]) : 1,
  };
}

export function toFen(pos) {
  const rows = [];
  for (let r = 0; r < ROWS; r++) {
    let line = "";
    let empty = 0;
    for (let c = 0; c < COLS; c++) {
      const ch = pos.board[r][c];
      if (ch === null) {
        empty++;
      } else {
        if (empty) {
          line += String(empty);
          empty = 0;
        }
        line += ch;
      }
    }
    if (empty) line += String(empty);
    rows.push(line);
  }
  return `${rows.join("/")} ${pos.side === RED ? "w" : "b"} - - ${
    pos.halfmove || 0
  } ${pos.fullmove || 1}`;
}

// ------------------------------------------------------------------ UCI
export function moveToUci(move) {
  const [fr, fc, tr, tc] = move;
  return `${String.fromCharCode(97 + fc)}${9 - fr}${String.fromCharCode(97 + tc)}${9 - tr}`;
}

export function uciToMove(uci) {
  return [9 - Number(uci[1]), uci.charCodeAt(0) - 97, 9 - Number(uci[3]), uci.charCodeAt(2) - 97];
}

// ------------------------------------------------------------------ 走法生成
const KING_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ADVISOR_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const BISHOP_DIRS = [[2, 2], [2, -2], [-2, 2], [-2, -2]];
const KNIGHT_DIRS = [
  [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
  [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1],
];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// 伪合法走法（不检查是否送将），返回 [[fr,fc,tr,tc], ...]
export function genPseudo(board, side) {
  const out = [];
  for (let r = 0; r < ROWS; r++) {
    const row = board[r];
    for (let c = 0; c < COLS; c++) {
      const ch = row[c];
      if (!ch || colorOf(ch) !== side) continue;
      const kind = ch.toUpperCase();

      if (kind === "K") {
        for (const [dr, dc] of KING_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inPalace(nr, nc, side)) continue;
          const t = board[nr][nc];
          if (t === null || colorOf(t) !== side) out.push([r, c, nr, nc]);
        }
      } else if (kind === "A") {
        for (const [dr, dc] of ADVISOR_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inPalace(nr, nc, side)) continue;
          const t = board[nr][nc];
          if (t === null || colorOf(t) !== side) out.push([r, c, nr, nc]);
        }
      } else if (kind === "B") {
        for (const [dr, dc] of BISHOP_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inside(nr, nc) || !inOwnHalf(nr, side)) continue;
          if (board[r + dr / 2][c + dc / 2] !== null) continue; // 塞象眼
          const t = board[nr][nc];
          if (t === null || colorOf(t) !== side) out.push([r, c, nr, nc]);
        }
      } else if (kind === "N") {
        for (const [dr, dc, lr, lc] of KNIGHT_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inside(nr, nc)) continue;
          if (board[r + lr][c + lc] !== null) continue; // 蹩马腿
          const t = board[nr][nc];
          if (t === null || colorOf(t) !== side) out.push([r, c, nr, nc]);
        }
      } else if (kind === "R") {
        for (const [dr, dc] of ORTHO) {
          let nr = r + dr;
          let nc = c + dc;
          while (inside(nr, nc)) {
            const t = board[nr][nc];
            if (t === null) {
              out.push([r, c, nr, nc]);
            } else {
              if (colorOf(t) !== side) out.push([r, c, nr, nc]);
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (kind === "C") {
        for (const [dr, dc] of ORTHO) {
          let nr = r + dr;
          let nc = c + dc;
          let screen = false;
          while (inside(nr, nc)) {
            const t = board[nr][nc];
            if (!screen) {
              if (t === null) {
                out.push([r, c, nr, nc]);
              } else {
                screen = true; // 找到炮架
              }
            } else if (t !== null) {
              if (colorOf(t) !== side) out.push([r, c, nr, nc]);
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (kind === "P") {
        const fwd = side === RED ? -1 : 1;
        const nr = r + fwd;
        if (inside(nr, c)) {
          const t = board[nr][c];
          if (t === null || colorOf(t) !== side) out.push([r, c, nr, c]);
        }
        const crossed = side === RED ? r <= 4 : r >= 5;
        if (crossed) {
          for (const dc of [1, -1]) {
            const nc = c + dc;
            if (!inside(r, nc)) continue;
            const t = board[r][nc];
            if (t === null || colorOf(t) !== side) out.push([r, c, r, nc]);
          }
        }
      }
    }
  }
  return out;
}

// 返回 { board: 新棋盘, cap: 被吃棋子 }，原棋盘不被修改
export function applyMove(board, move) {
  const [fr, fc, tr, tc] = move;
  const nb = board.map((row) => row.slice());
  const cap = nb[tr][tc];
  nb[tr][tc] = nb[fr][fc];
  nb[fr][fc] = null;
  return { board: nb, cap };
}

export function findKing(board, color) {
  const target = color === RED ? "K" : "k";
  for (let r = 0; r < ROWS; r++) {
    const row = board[r];
    for (let c = 0; c < COLS; c++) {
      if (row[c] === target) return [r, c];
    }
  }
  return null;
}

// 将帅照面（同列且中间无子）
export function kingsFacing(board) {
  const k1 = findKing(board, RED);
  const k2 = findKing(board, BLACK);
  if (!k1 || !k2 || k1[1] !== k2[1]) return false;
  const c = k1[1];
  const r1 = Math.min(k1[0], k2[0]);
  const r2 = Math.max(k1[0], k2[0]);
  for (let r = r1 + 1; r < r2; r++) {
    if (board[r][c] !== null) return false;
  }
  return true;
}

export function squareAttacked(board, sq, bySide) {
  for (const mv of genPseudo(board, bySide)) {
    if (mv[2] === sq[0] && mv[3] === sq[1]) return true;
  }
  return false;
}

export function inCheck(board, color) {
  const king = findKing(board, color);
  if (king === null) return true;
  if (kingsFacing(board)) return true;
  return squareAttacked(board, king, opp(color));
}

export function legalMoves(pos) {
  const { board, side } = pos;
  const result = [];
  for (const mv of genPseudo(board, side)) {
    const { board: nb } = applyMove(board, mv);
    if (findKing(nb, side) === null) continue; // 不可能发生，保险
    if (inCheck(nb, side)) continue;
    result.push(mv);
  }
  return result;
}

export function isLegal(pos, move) {
  return legalMoves(pos).some(
    (m) => m[0] === move[0] && m[1] === move[1] && m[2] === move[2] && m[3] === move[3]
  );
}

// { "r,c": [[tr,tc], ...] } 供前端高亮
export function moveMap(pos) {
  const out = {};
  for (const [fr, fc, tr, tc] of legalMoves(pos)) {
    const key = `${fr},${fc}`;
    if (!out[key]) out[key] = [];
    out[key].push([tr, tc]);
  }
  return out;
}

export function movesFrom(pos, r, c) {
  return legalMoves(pos).filter((m) => m[0] === r && m[1] === c).map((m) => [m[2], m[3]]);
}

// ------------------------------------------------------------------ 评估（兜底 AI / 复盘共用）
// rr = 以本方底线为 9 的镜像行号，c = 列
function positional(kind, rr, c) {
  const center = 4 - Math.abs(c - 4);
  if (kind === "P") {
    if (rr >= 5) return 5 * (5 - rr) + center; // 未过河
    return 70 + 6 * (5 - rr) + center * 2; // 过河兵显著升值
  }
  if (kind === "N") return (9 - rr) * 5 + center * 6;
  if (kind === "C") return (9 - rr) * 3 + center * 4;
  if (kind === "R") return (9 - rr) * 2 + center * 3;
  return 0;
}

// 该方视角的分值
export function staticEval(board, side) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const ch = board[r][c];
      if (!ch) continue;
      const kind = ch.toUpperCase();
      const red = ch === ch.toUpperCase();
      const rr = red ? r : 9 - r;
      const v = PIECE_VALUE[kind] + positional(kind, rr, c);
      score += red ? v : -v;
    }
  }
  return side === RED ? score : -score;
}

export function materialBalance(board) {
  let diff = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const ch = board[r][c];
      if (!ch || ch.toUpperCase() === "K") continue;
      const v = PIECE_VALUE[ch.toUpperCase()];
      diff += ch === ch.toUpperCase() ? v : -v;
    }
  }
  return diff;
}
