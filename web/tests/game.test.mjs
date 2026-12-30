// 对局 / AI / 助教 / Facade 的自测（等价于后端 tools/selftest.py 里"能下完一盘"的那部分）
// 跑法：node web/tests/game.test.mjs

import assert from "node:assert/strict";
import { START_FEN, RED, parseFen, legalMoves, isLegal, toFen } from "../core/rules.js";
import { Game, newGame, GAMES, resultText } from "../core/game.js";
import { chooseMove, chooseMoves } from "../core/ai.js";
import { reviewGame } from "../core/coach.js";
import api from "../js/local-api.js";

let pass = 0;
const fails = [];
async function check(name, fn) {
  try {
    await fn();
    pass++;
  } catch (e) {
    fails.push(`${name}: ${e.message}`);
  }
}

// ---------------------------------------------------------------- 对局流程
await check("新开局：初始局面、轮到玩家", async () => {
  const g = await newGame("r", 1);
  const st = g.state();
  assert.equal(st.fen, START_FEN);
  assert.equal(st.turn, "player");
  assert.equal(st.status, "playing");
  // 玩家一侧的高亮表：红方 44 个合法着法
  const total = Object.values(st.legal_by_square).reduce((s, arr) => s + arr.length, 0);
  assert.equal(total, 44);
});

await check("走一步 + AI 应手：历史两条、中文记谱正确", async () => {
  const g = await newGame("r", 1);
  g.play([7, 7, 7, 4]); // 炮二平五
  await g.aiMove();
  const st = g.state();
  assert.equal(st.move_texts.length, 2);
  assert.equal(st.move_texts[0].text, "炮二平五");
  assert.ok(st.move_texts[1].text.length >= 3, "AI 那一步也要有记谱");
  assert.equal(st.move_texts[0].side, RED);
  assert.equal(st.side, RED, "AI 走完该轮到玩家");
  assert.equal(st.in_check, false);
});

await check("AI 走的都是合法着法（连走 6 步）", async () => {
  const g = await newGame("r", 1);
  for (let i = 0; i < 3; i++) {
    const st = g.state();
    const mv = st.move_texts.length ? null : [7, 7, 7, 4];
    if (mv) {
      g.play(mv);
    } else {
      // 玩家随便挑一个合法着法（只挑不吃子的，避免提前结束）
      const legal = legalMoves(g.pos).filter((m) => !g.pos.board[m[2]][m[3]]);
      g.play(legal[0]);
    }
    await g.aiMove();
  }
  assert.equal(g.history.length, 6, "三步玩家 + 三步 AI");
  for (const item of g.history) {
    assert.ok(item.fen_after && item.fen_after.includes(" "), "每步都要记 fen_after");
  }
});

await check("悔棋：退回自己该走的那一手", async () => {
  const g = await newGame("r", 1);
  g.play([7, 7, 7, 4]);
  await g.aiMove();
  g.play([9, 7, 7, 6]); // 马二进三
  await g.aiMove();
  const before = g.history.length;
  g.undo();
  assert.ok(g.history.length < before, "悔棋后手数要变少");
  assert.equal(g.pos.side, RED, "退到自己走");
  assert.equal(g.state().turn, "player");
});

await check("认输：状态与文案", async () => {
  const g = await newGame("r", 1);
  g.resign();
  const st = g.state();
  assert.equal(st.status, "black_win");
  assert.equal(st.turn, "over");
  assert.equal(resultText(st.status, "r", st.reason), "黑方胜 —— AI（认输）");
});

await check("非法走法要被拒绝", async () => {
  const g = await newGame("r", 1);
  assert.throws(() => g.play([9, 4, 0, 4]), /非法走法/);
});

// ---------------------------------------------------------------- AI / 求助
await check("AI 选得出合法着法", async () => {
  const pos = parseFen(START_FEN);
  const mv = chooseMove(pos, 2);
  assert.ok(mv && isLegal(pos, mv));
});

await check("求助给出多路候选且全部合法", async () => {
  const pos = parseFen(START_FEN);
  const ranked = chooseMoves(pos, 2, 3);
  assert.equal(ranked.length, 3);
  for (const item of ranked) assert.ok(isLegal(pos, item.move), "候选必须合法");
  assert.ok(ranked[0].cp >= ranked[1].cp, "第 0 个应是最推荐的");
});

// ---------------------------------------------------------------- 复盘
await check("复盘：有步骤、有评语、统计齐全", async () => {
  const g = await newGame("r", 1);
  g.play([7, 7, 7, 4]);
  await g.aiMove();
  const rv = reviewGame(g);
  assert.equal(rv.steps.length, 2);
  assert.ok(rv.steps[0].comment.includes("炮二平五"));
  assert.equal(rv.summary.total, 2);
  assert.ok(rv.summary.accuracy >= 0 && rv.summary.accuracy <= 100);
  assert.ok(["good", "ok", "doubt", "blunder"].includes(rv.steps[0].css));
});

// ---------------------------------------------------------------- Facade（前端真正走的那条路）
await check("Facade: /api/meta", async () => {
  const m = await api.handle("/api/meta", {});
  // 0.11.0 起静态版的内核换成皮卡鱼 WASM（Node 里没有 Worker，只会走回落，但元信息照报）
  assert.equal(m.ai, "pikafish");
  assert.equal(m.engine.name.includes("WebAssembly"), true);
  assert.equal(m.levels.length, 4);
  assert.ok(/static|local/.test(m.version));
});

await check("Facade: /api/new → /api/move → 状态一致", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 1 });
  assert.equal(st.fen, START_FEN);
  const after = await api.handle("/api/move", {
    game_id: st.id,
    src: [7, 7],
    dst: [7, 4],
  });
  assert.equal(after.move_texts[0].text, "炮二平五");
  assert.equal(after.move_texts.length, 2, "AI 应手也该在里面");
  assert.equal(after.turn, "player");
});

await check("Facade: /api/eval 给胜率与优势描述", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 1 });
  const ev = await api.handle("/api/eval", { game_id: st.id });
  assert.ok(ev.winrate >= 40 && ev.winrate <= 60, "开局胜率应在 50% 附近");
  assert.equal(ev.source, "static");
  assert.ok(typeof ev.advantage === "string" && ev.advantage.length > 0);
});

await check("Facade: /api/hint 返回可落子的候选", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 1 });
  const h = await api.handle("/api/hint", { game_id: st.id, depth: 6 });
  assert.ok(h.hints.length >= 1);
  const first = h.hints[0];
  assert.ok(Array.isArray(first.src) && Array.isArray(first.dst));
  assert.ok(first.text.length >= 3);
  assert.ok(first.why.length > 0, "要有一句讲棋");
});

await check("Facade: /api/review 与 /api/undo", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 1 });
  const after = await api.handle("/api/move", { game_id: st.id, src: [7, 7], dst: [7, 4] });
  const rv = await api.handle("/api/review", { game_id: after.id });
  assert.ok(rv.steps.length >= 1);
  const undone = await api.handle("/api/undo", { game_id: after.id });
  assert.equal(undone.move_texts.length, 0, "悔棋应清空到开局");
  assert.equal(undone.fen, START_FEN);
});

await check("Facade: 玩家执黑时 AI 先走", async () => {
  const st = await api.handle("/api/new", { side: "b", level: 1 });
  assert.equal(st.move_texts.length, 1, "AI（红）已经先走一步");
  assert.equal(st.move_texts[0].side, RED, "先走的是红方 AI");
  assert.equal(st.side, "b", "走完之后轮到玩家（黑）");
  assert.equal(st.turn, "player");
  assert.ok(GAMES.has(st.id));
});

// 0.15.0：defer 让「玩家落子」和「AI 应手」分成两次请求，中间留给中央文字动画
await check("Facade: /api/move defer 只走玩家一步，/api/ai 再补 AI", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 1 });
  const t0 = Date.now();
  const mine = await api.handle("/api/move", { game_id: st.id, src: [7, 7], dst: [7, 4], defer: true });
  const mineMs = Date.now() - t0;
  assert.equal(mine.move_texts.length, 1, "只走了自己这一手");
  assert.equal(mine.await_ai, true, "告诉前端还有 AI 要走");
  assert.ok(mineMs < 1200, "这一请求不该停下来等 AI（实测 " + mineMs + "ms）");

  const ai = await api.handle("/api/ai", { game_id: st.id, quick: true });
  assert.equal(ai.move_texts.length, 2, "AI 补上了第二手");
  assert.equal(ai.side, "r", "又轮到玩家");
  assert.equal(ai.await_ai, undefined, "补完之后不再等 AI");
});

await check("Facade: /api/ai 在轮到玩家时是空操作", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 1 });
  const same = await api.handle("/api/ai", { game_id: st.id });
  assert.equal(same.move_texts.length, 0, "还没轮到自己走时不应动棋");
});

// ---------------------------------------------------------------- 输出
if (fails.length) {
  console.log(`✘ ${fails.length} 项失败 / 共 ${pass + fails.length} 项`);
  for (const f of fails) console.log("  " + f);
  process.exitCode = 1;
} else {
  console.log(`✔ 全部通过（${pass} 项）`);
}
