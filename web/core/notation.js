// 中文记谱（对照 app/notation.py）：把 (起 row/col) → (止 row/col) 翻成「炮二平五」「马8进7」
//
// 要点：
// 1. 红方用汉字数字（一~九），黑方用阿拉伯数字（1~9）。
// 2. 路数从各自右手边数：红 n 路 = col(9-n)；黑 n 路 = col(n-1)。
// 3. 同一横线 → 「平」+ 目标路数；朝对方 → 「进」，往回 → 「退」。
//    车/炮/兵/帅 的进退后面写「走几格」；马/相/仕 写「到达哪一路」。
// 4. 同一纵线有两颗以上同类子时，起始位置用「前/后/中」。

import { RED } from "./rules.js";

const NAME_RED = { K: "帅", A: "仕", B: "相", N: "马", R: "车", C: "炮", P: "兵" };
const NAME_BLACK = { K: "将", A: "士", B: "象", N: "马", R: "车", C: "炮", P: "卒" };
const CN_NUM = "一二三四五六七八九十";
const DIAGONAL = ["N", "B", "A"];

export function isRedPiece(ch) {
  return ch !== null && ch !== undefined && ch === ch.toUpperCase();
}

export function pieceName(ch) {
  const table = isRedPiece(ch) ? NAME_RED : NAME_BLACK;
  return table[ch.toUpperCase()] || "子";
}

// 列号 → 该方视角的路数（1~9）
export function fileNo(col, red) {
  return red ? 9 - col : col + 1;
}

export function numText(n, red) {
  const v = Math.max(1, Math.min(9, Math.trunc(n)));
  return red ? CN_NUM[v - 1] : String(v);
}

function sameFileRows(board, fc, ch) {
  const want = ch.toUpperCase();
  const red = isRedPiece(ch);
  const rows = [];
  for (let r = 0; r < 10; r++) {
    const other = board[r][fc];
    if (other && other.toUpperCase() === want && isRedPiece(other) === red) rows.push(r);
  }
  return rows;
}

// 由前到后：红方行号小的是前，黑方行号大的是前
function frontFirst(rows, red) {
  const sorted = rows.slice().sort((a, b) => a - b);
  return red ? sorted : sorted.reverse();
}

// 返回 [写法, 是否相对位置]
function positionPrefix(board, fr, fc, ch) {
  const red = isRedPiece(ch);
  const rows = sameFileRows(board, fc, ch);
  if (rows.length <= 1) return [numText(fileNo(fc, red), red), false];
  const order = frontFirst(rows, red);
  const idx = order.indexOf(fr);
  const n = order.length;
  if (n === 2) return [idx === 0 ? "前" : "后", true];
  if (n === 3) return [["前", "中", "后"][idx], true];
  if (idx === 0) return ["前", true];
  if (idx === n - 1) return ["后", true];
  return [numText(idx + 1, red), true];
}

// 标准中文记谱，如「炮二平五」「马8进7」「前车进一」
export function moveText(board, move) {
  const [fr, fc, tr, tc] = move;
  const ch = board[fr][fc];
  if (!ch) return "??";
  const red = isRedPiece(ch);
  const name = pieceName(ch);
  const [token, relative] = positionPrefix(board, fr, fc, ch);
  const head = relative ? token + name : name + token;

  if (tr === fr) return `${head}平${numText(fileNo(tc, red), red)}`;

  const forward = red ? tr < fr : tr > fr;
  const act = forward ? "进" : "退";
  const tail = DIAGONAL.includes(ch.toUpperCase())
    ? numText(fileNo(tc, red), red)
    : numText(Math.abs(tr - fr), red);
  return `${head}${act}${tail}`;
}

// 同一手的人话版（悬停提示用）：红炮：二路 → 五路（横走 2 格）
export function movePlain(board, move) {
  const [fr, fc, tr, tc] = move;
  const ch = board[fr][fc];
  if (!ch) return "";
  const red = isRedPiece(ch);
  const who = (red ? "红" : "黑") + pieceName(ch);
  const a = fileNo(fc, red);
  const b = fileNo(tc, red);
  if (tr === fr) {
    return `${who}：${numText(a, red)}路 → ${numText(b, red)}路（横走 ${Math.abs(tc - fc)} 格）`;
  }
  const forward = red ? tr < fr : tr > fr;
  return `${who}：${numText(a, red)}路 ${forward ? "朝对方走" : "往回走"} ${Math.abs(tr - fr)} 格（还是 ${
    numText(a, red)
  } 路）`;
}

export function describe(board, move) {
  return [moveText(board, move), movePlain(board, move)];
}

export { RED };
