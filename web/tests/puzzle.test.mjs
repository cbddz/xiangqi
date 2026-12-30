// 残局闯关 Facade 自测：题库完整性、提示、判题、通关记录、重置
// 跑法：node web/tests/puzzle.test.mjs
//
// 注意：Node 里没有 WASM 引擎 Worker，杀势复核会走「引擎不可用→宽容放行」分支，
// 所以这里只断言不依赖引擎的部分（终局绝杀、数据合法、接口结构、重置）。
// 「杀势走丢自动重置」由浏览器 + 皮卡鱼环境验证（见 docs 截图/手动用例）。

import assert from "node:assert/strict";
import { PUZZLES, publicList, getPuzzle, LEVEL_NAME } from "../core/puzzles.js";
import { parseFen, uciToMove, legalMoves } from "../core/rules.js";
import { Game, getGame } from "../core/game.js";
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

// ---------------------------------------------------------------- 题库数据
await check("题库非空、难度三档齐、每题字段与文案齐全", () => {
  assert.ok(PUZZLES.length >= 7, `题库至少 7 题，当前 ${PUZZLES.length}`);
  const levels = new Set(PUZZLES.map((p) => p.level));
  assert.deepEqual([...levels].sort(), [1, 2, 3]);
  for (const p of PUZZLES) {
    assert.ok(p.id && p.name && p.fen && p.solution && p.tip);
    assert.ok(LEVEL_NAME[p.level]);
    assert.ok(p.mate >= 1);
  }
});

await check("列表接口不泄露 fen/solution/tip", () => {
  const list = publicList();
  assert.equal(list.length, PUZZLES.length);
  for (const item of list) {
    assert.equal(item.fen, undefined);
    assert.equal(item.solution, undefined);
    assert.equal(item.tip, undefined);
    assert.ok(item.level_name);
  }
});

await check("每题 FEN 可解析，且提示首着在初始局面合法", () => {
  for (const p of PUZZLES) {
    const pos = parseFen(p.fen);
    assert.equal(pos.side, "r", `${p.id} 应红先`);
    const mv = uciToMove(p.solution);
    const ok = legalMoves(pos).some(
      (m) => m[0] === mv[0] && m[1] === mv[1] && m[2] === mv[2] && m[3] === mv[3]
    );
    assert.ok(ok, `${p.id} 的 solution ${p.solution} 必须是合法着法`);
  }
});

// ---------------------------------------------------------------- 开局 / 提示
await check("puzzle/start：进入闯关态、玩家执红、带题目信息", async () => {
  const st = await api.handle("/api/puzzle/start", { id: "p01" });
  assert.equal(st.puzzle.id, "p01");
  assert.equal(st.puzzle.name, "车马炮一步杀");
  assert.equal(st.puzzle.level, 1);
  assert.equal(st.turn, "player");
  assert.equal(st.player_side, "r");
  assert.equal(st.puzzle_moves_left, 1);
  // state 里同样不回传 solution/fen
  assert.equal(st.puzzle.solution, undefined);
  assert.equal(st.puzzle.fen, undefined);
});

await check("puzzle/start 不存在的题号报错", async () => {
  await assert.rejects(() => api.handle("/api/puzzle/start", { id: "nope" }), /没有这道题/);
});

await check("puzzle/hint：返回中文记谱与坐标", async () => {
  const st = await api.handle("/api/puzzle/start", { id: "p02" });
  const h = await api.handle("/api/puzzle/hint", { game_id: st.id });
  assert.ok(h.move && h.move.length >= 3, "应有中文着法，如 炮二平五");
  assert.ok(Array.isArray(h.src) && h.src.length === 2);
  assert.ok(Array.isArray(h.dst) && h.dst.length === 2);
  assert.equal(h.mate, 1);
  assert.ok(h.tip);
});

// ---------------------------------------------------------------- 判题
await check("三个一步杀：走提示首着直接 win 并记入 solved", async () => {
  for (const id of ["p01", "p02", "p03"]) {
    const st = await api.handle("/api/puzzle/start", { id });
    const h = await api.handle("/api/puzzle/hint", { game_id: st.id });
    const out = await api.handle("/api/move", {
      game_id: st.id, src: h.src, dst: h.dst,
    });
    assert.equal(out.puzzle_result, "win", `${id} 应判通关`);
    assert.equal(out.status, "red_win");
    assert.match(out.puzzle_msg, /绝杀/);
  }
  const list = await api.handle("/api/puzzle/list", {});
  for (const id of ["p01", "p02", "p03"]) {
    assert.ok(list.solved.includes(id), `${id} 应在 solved 列表`);
  }
});

await check("多步杀首着后黑方会防守，返回 playing 结构且不卡死", async () => {
  const st = await api.handle("/api/puzzle/start", { id: "p05" });
  const h = await api.handle("/api/puzzle/hint", { game_id: st.id });
  const out = await api.handle("/api/move", {
    game_id: st.id, src: h.src, dst: h.dst,
  });
  assert.ok(["playing", "win", "fail"].includes(out.puzzle_result));
  // 红走一步 + 黑防守一步
  assert.equal(out.move_texts.length, 2);
  assert.ok(out.puzzle_msg);
});

await check("闯关里走非法着法抛错且不改变历史", async () => {
  const st = await api.handle("/api/puzzle/start", { id: "p04" });
  await assert.rejects(
    () => api.handle("/api/move", { game_id: st.id, src: [0, 0], dst: [4, 4] }),
    /非法走法/
  );
  const g = getGame(st.id);
  assert.equal(g.history.length, 0);
});

// ---------------------------------------------------------------- 重置
await check("Game.loadFen：走错后能回到初始局面并清空历史", () => {
  const p = getPuzzle("p05");
  const g = new Game("r", 4, p.fen);
  const mv = uciToMove(p.solution);
  g.play([mv[0], mv[1], mv[2], mv[3]]);
  assert.ok(g.history.length >= 1);
  g.loadFen(p.fen);
  assert.equal(g.history.length, 0);
  assert.equal(g.status, "playing");
  assert.equal(g.pos.side, "r");
});

await check("普通对局不受闯关分支影响（puzzle=null）", async () => {
  const st = await api.handle("/api/new", { side: "r", level: 2 });
  assert.equal(st.puzzle, null);
  assert.equal(st.puzzle_result, undefined);
});

// ---------------------------------------------------------------- 汇总
console.log(fails.length ? `\n✗ ${fails.length} 项失败：\n` + fails.join("\n") : `\n✔ 全部通过（${pass} 项）`);
process.exit(fails.length ? 1 : 0);
