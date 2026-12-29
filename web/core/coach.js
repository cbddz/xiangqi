// AI 助教（对照 app/coach.py）：只负责把「评估结果」翻译成人话
//
// 静态版没有皮卡鱼时，评估用 rules.staticEval（子力 + 位置），所以复盘结论的
// 语气会保守一些——分值档位一致，深算能力可比不了引擎，这一点在页面上也写清楚了。

import { RED, START_FEN, parseFen, toFen, staticEval, PIECE_VALUE } from "./rules.js";
import { moveText as notationText, movePlain as notationPlain } from "./notation.js";
import { chooseMove } from "./ai.js";

// 损失阈值（分）：0-40 好棋 / 40-100 可行 / 100-250 疑问手 / 250+ 失误
const TAGS = [
  [40, "好棋", "good"],
  [100, "可行", "ok"],
  [250, "疑问手", "doubt"],
  [1e9, "失误", "blunder"],
];
const PIECE_LABEL = { K: "老将", A: "士", B: "象", N: "马", R: "车", C: "炮", P: "兵" };

export function tagOf(loss) {
  for (const [limit, name, css] of TAGS) if (loss < limit) return [name, css];
  return ["失误", "blunder"];
}

// 局面评估（红方视角）：静态版一律用静态评估
export function evaluateFen(fen) {
  const pos = parseFen(fen);
  return [staticEval(pos.board, RED), "static"];
}

export function moveText(board, move) {
  return notationText(board, move);
}

export function movePlain(board, move) {
  return notationPlain(board, move);
}

// 把一个失误翻译成教练语气的一段话（模板版，后面可以换成大模型）
export function narrate(step, boardBefore, loss, tag, recommend) {
  const side = step.side === "r" ? "红方" : "黑方";
  const cap = step.capture;
  let head = `第 ${step.turn} 回合${side}走 ${step.text}。`;

  if (tag === "好棋") return head + "这步接近引擎首选，保持这个判断。";
  if (tag === "可行") return head + `方向没问题，评价值波动 ${loss} 分，属于正常范围。`;

  let reason;
  if (cap && (PIECE_VALUE[cap.toUpperCase()] || 0) >= 400) reason = `把${PIECE_LABEL[cap.toUpperCase()]}送给了对手`;
  else if (loss >= 250) reason = `局面评分直接掉了 ${loss} 分`;
  else reason = `比最佳选择差了 ${loss} 分`;

  const tail = recommend
    ? `引擎更看好 ${recommend}。`
    : "建议落子前先检查：对手有没有吃子、将军、抽将的手段。";
  return head + reason + "。" + tail;
}

// 复盘整盘棋：逐步分析 + 整体统计
export function reviewGame(game, topN = 3) {
  const steps = [];
  let prevFen = toFen(parseFen(START_FEN));

  for (const item of game.history) {
    const fenAfter = item.fen_after;
    const [vBefore, src] = evaluateFen(prevFen);
    const [vAfter] = evaluateFen(fenAfter);
    // 统一换算成"行棋方视角"：分值下降即为损失
    const loss = Math.max(0, Math.min(item.side === RED ? vBefore - vAfter : vAfter - vBefore, 3000));
    const [tag, css] = tagOf(loss);
    steps.push({
      ply: item.ply,
      turn: item.turn,
      side: item.side,
      text: notationText(item.board_before, item.move),
      plain: notationPlain(item.board_before, item.move),
      uci: item.uci,
      loss,
      tag,
      css,
      fen_before: prevFen,
      fen_after: fenAfter,
      capture: item.capture,
      source: src,
    });
    prevFen = fenAfter;
  }

  // 只给最严重的几手补"推荐走法"（要跑搜索，不能每一步都算）
  const worst = steps.slice().sort((a, b) => b.loss - a.loss).slice(0, topN);
  const worstPlies = new Set(worst.map((s) => s.ply));
  for (const step of steps) {
    let recommend = null;
    if (worstPlies.has(step.ply) && step.loss >= 100) {
      const pos = parseFen(step.fen_before);
      const best = chooseMove(pos, 2);
      if (best) recommend = notationText(pos.board, best);
    }
    step.comment = narrate(step, null, Math.trunc(step.loss), step.tag, recommend);
  }

  const count = (css) => steps.filter((s) => s.css === css).length;
  const good = count("good");
  const ok = count("ok");
  const doubt = count("doubt");
  const blunder = count("blunder");
  const total = steps.length || 1;
  const accuracy = Math.round(((good + ok * 0.6) / total) * 100);

  return {
    steps,
    summary: {
      total: steps.length,
      good,
      ok,
      doubt,
      blunder,
      accuracy,
      avg_loss: Math.round(steps.reduce((s, x) => s + x.loss, 0) / total),
      worst: worst.map((s) => ({ ply: s.ply, text: s.text, loss: s.loss })),
      evaluator: steps.length ? steps[0].source : "static",
    },
  };
}
