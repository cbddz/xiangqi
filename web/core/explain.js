// AI 讲棋（对照 app/explain.py）：只用规则能确认的事实——吃子、将军、解将、出子、过河、占中
//
// 刻意不编"意图深远"这种没法验证的解说，每句话都能在棋盘上对上，答辩时站得住。

import { RED, colorOf, applyMove, inCheck, opp } from "./rules.js";

const PIECE_NAME = {
  R: "车", N: "马", B: "相", A: "仕", K: "帅", C: "炮", P: "兵",
  r: "车", n: "马", b: "象", a: "士", k: "将", c: "炮", p: "卒",
};
const VALUE = { R: 900, N: 400, C: 450, P: 100, B: 200, A: 200, K: 0 };

export function pieceName(ch) {
  return PIECE_NAME[ch] || "棋子";
}

// 己方后场：红方在下三线，黑方在上三线
function homeRow(r, side) {
  return side === RED ? r >= 7 : r <= 2;
}

// 是否已过河（红方 r<5，黑方 r>4）
function crossedRiver(r, side) {
  return side === RED ? r < 5 : r > 4;
}

// 路数（只给数字/汉字）：红方从左到右是 九…一，黑方从左到右是 1…9
export function laneName(col, side) {
  const n = side === RED ? 9 - col : col + 1;
  return side === RED ? "一二三四五六七八九"[n - 1] : String(n);
}

function isForward(fr, tr, side) {
  return side === RED ? tr < fr : tr > fr;
}

// 返回一句中文讲棋（可能为空字符串）
export function explain(boardBefore, move) {
  const [fr, fc, tr, tc] = move;
  const piece = boardBefore[fr][fc];
  if (!piece) return "";
  const side = colorOf(piece);
  const name = pieceName(piece);
  const parts = [];

  const cap = boardBefore[tr][tc];
  if (cap) {
    const gain = VALUE[cap.toUpperCase()] || 0;
    parts.push(`吃掉${pieceName(cap)}（子力约 ${gain} 分）`);
  }

  const { board: nb } = applyMove(boardBefore, move);
  if (inCheck(nb, opp(side))) parts.push("顺手将军");
  if (inCheck(boardBefore, side)) parts.unshift("先把自己的将解开");

  // 大子出动 / 过河
  if (["R", "N", "C"].includes(piece.toUpperCase())) {
    if (homeRow(fr, side) && !homeRow(tr, side)) parts.push(`把${name}从后方开出来`);
    else if (!crossedRiver(fr, side) && crossedRiver(tr, side)) parts.push(`${name}过河参战`);
  }

  if (piece === "P") {
    if (crossedRiver(tr, RED) && !crossedRiver(fr, RED)) parts.push("兵过河，威胁变大");
    else if (fc === tc && isForward(fr, tr, side)) parts.push("兵向前顶一步，给后面的大子让路");
    else if (fr === tr && fc !== tc) parts.push(`兵平${laneName(tc, side)}路，扩大控制面`);
  }

  // 占中路（四五路）——象棋里最重要的两条线
  if (["R", "C"].includes(piece.toUpperCase()) && tc === 4 && fc !== 4) {
    if (piece.toUpperCase() === "C" && homeRow(fr, side)) parts.push("架中炮，炮口直指中路");
    else parts.push("占到中路");
  }

  if (parts.length === 0) {
    if (piece.toUpperCase() === "R" && fr === tr) {
      parts.push(
        homeRow(fr, side)
          ? `车平${laneName(tc, side)}路，先占住这条线，等出车的时机`
          : `车平${laneName(tc, side)}路，换个方向压过去`
      );
    } else if (piece.toUpperCase() === "R" && fc === tc) {
      parts.push(`车沿${laneName(tc, side)}路推进一步`);
    } else if (piece.toUpperCase() === "C" && fr === tr) {
      parts.push(`炮平${laneName(tc, side)}路，换个方向瞄准`);
    } else if (piece.toUpperCase() === "C" && fc === tc) {
      parts.push(`炮沿${laneName(tc, side)}路挪一挪炮位，找炮架`);
    } else if (piece.toUpperCase() === "N" && homeRow(fr, side)) {
      parts.push("起马出子，马比车炮更适合占要点");
    } else if (["N", "B", "A"].includes(piece.toUpperCase())) {
      parts.push(`${name}换位，调整防守`);
    } else if (piece.toUpperCase() === "K") {
      parts.push("帅（将）挪一步，避开被照面或被将的线路");
    } else {
      parts.push(`调整${name}的位置`);
    }
  }
  return parts.join("；");
}

// 在基础讲棋后面补一句分值对比
export function explainWithScore(boardBefore, move, cpBest, cpAlt) {
  let text = explain(boardBefore, move);
  if (cpBest !== null && cpBest !== undefined && cpAlt !== null && cpAlt !== undefined) {
    const gap = Math.trunc(cpBest - cpAlt);
    if (gap >= 60) text += `；比第二选择高 ${gap} 分`;
    else if (gap <= 20) text += `；跟第二选择差不多（差 ${Math.max(0, gap)} 分）`;
  }
  return text;
}
