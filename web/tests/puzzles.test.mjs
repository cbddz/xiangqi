// 题库验收：每道题都必须是「红先、N 步内强制将死」，而且刚好不是 N-1 步就能杀
// 这里用的是「全部红方着法都搜」的全宽搜索（生成脚本为了速度只搜将军着法），
// 相当于换一套实现复核一遍，防止题目和 mate 标注对不上。
import assert from "node:assert/strict";
import {
  RED, BLACK, legalMoves, applyMove, inCheck, kingsFacing, parseFen,
} from "../core/rules.js";
import { PUZZLES, LEVEL_NAME, getPuzzle, publicList } from "../core/puzzles.js";

let passed = 0;
let failed = 0;
function ok(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failed += 1;
    console.error("✗ " + name + "：" + err.message);
    process.exitCode = 1;
  }
}

const after = (board, mv, side) => ({
  board: applyMove(board, mv).board, side, halfmove: 0, fullmove: 1,
});
const isMate = (pos) => inCheck(pos.board, pos.side) && legalMoves(pos).length === 0;

// 红方能否在 n 步内强制将死（全宽：所有红方着法都考虑）
function forcedMate(pos, n) {
  if (n <= 0) return false;
  for (const mv of legalMoves(pos)) {
    if (isMate(after(pos.board, mv, BLACK))) return true;
    if (n === 1) continue;
    const np = after(pos.board, mv, BLACK);
    const replies = legalMoves(np);
    if (!replies.length) continue;                 // 困毙不算杀
    let all = true;
    for (const rep of replies) {
      const np2 = after(np.board, rep, RED);
      if (isMate(np2)) continue;
      if (!forcedMate(np2, n - 1)) { all = false; break; }
    }
    if (all) return true;
  }
  return false;
}

ok("题库非空且 id 唯一", () => {
  assert.ok(PUZZLES.length >= 10, "题目太少：" + PUZZLES.length);
  const ids = PUZZLES.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "有重复 id");
});

ok("列表题面不泄题（不含 fen/solution）", () => {
  for (const item of publicList()) {
    assert.ok(!("fen" in item), item.id + " 列表里带了 fen");
    assert.ok(!("solution" in item), item.id + " 列表里带了 solution");
    assert.ok(item.level_name && LEVEL_NAME[item.level]);
  }
});

ok("按 id 能取到题", () => {
  assert.equal(getPuzzle("p01").id, "p01");
  assert.equal(getPuzzle("不存在"), null);
});

const bad = [];
for (const p of PUZZLES) {
  const pos = parseFen(p.fen);
  const tag = p.id + " " + p.name;
  try {
    assert.equal(pos.side, RED, tag + " 不是红先");
    assert.ok(!kingsFacing(pos.board), tag + " 开局将帅照面（非法局面）");
    assert.ok(!inCheck(pos.board, BLACK), tag + " 黑方一开局就被将军");
    const legal = legalMoves(pos);
    assert.ok(legal.length > 0, tag + " 红方一步都走不了");

    // 用 UCI 反查首着（solution 是 UCI，例如 c9c8）
    const files = "abcdefghi";
    const fr = 9 - Number(p.solution[1]);
    const fc = files.indexOf(p.solution[0]);
    const tr = 9 - Number(p.solution[3]);
    const tc = files.indexOf(p.solution[2]);
    const mv = [fr, fc, tr, tc];
    const isMove = legal.some((m) => m[0] === fr && m[1] === fc && m[2] === tr && m[3] === tc);
    assert.ok(isMove, tag + " 首着 " + p.solution + " 不是合法着法");
    const np = after(pos.board, mv, BLACK);
    if (p.mate === 1) {
      assert.ok(inCheck(np.board, BLACK), tag + " 一步杀的首着必须将军");
    }

    // mate 标注要对得起搜索：N 步能杀，N-1 步不能
    assert.ok(forcedMate(pos, p.mate), tag + " 实际不是 " + p.mate + " 步内将死");
    if (p.mate > 1) {
      assert.ok(!forcedMate(pos, p.mate - 1), tag + " 其实 " + (p.mate - 1) + " 步就能杀，标注偏了");
    }
  } catch (err) {
    bad.push(tag + "：" + err.message);
  }
}

ok("每道题都验证通过", () => {
  assert.deepEqual(bad, [], "有题目没通过：\n" + bad.join("\n"));
});

console.log(
  failed === 0
    ? `✔ 全部通过（${passed} 项，题库 ${PUZZLES.length} 道，逐题复核 ${PUZZLES.length} 道）`
    : `✗ 有 ${failed} 项没过`
);
