// 规则层与记谱层的自测：把后端 tools/selftest.py、test_notation.py 的关键断言搬到 JS
// 跑法：node web/tests/core.test.mjs

import assert from "node:assert/strict";
import {
  START_FEN, RED, BLACK, parseFen, toFen, legalMoves, moveToUci, uciToMove,
  isLegal, moveMap, inCheck, findKing, kingsFacing, staticEval, emptyBoard,
} from "../core/rules.js";
import { moveText, movePlain } from "../core/notation.js";

let pass = 0;
const fails = [];
function check(name, fn) {
  try {
    fn();
    pass++;
  } catch (e) {
    fails.push(`${name}: ${e.message}`);
  }
}

// ---------------------------------------------------------------- 基本局面
check("初始局面 44 个合法走法", () => {
  assert.equal(legalMoves(parseFen(START_FEN)).length, 44);
});

check("FEN 往返一致", () => {
  const pos = parseFen(START_FEN);
  assert.equal(toFen(pos), START_FEN);
});

check("引擎开局着法 h2e2 = 炮二平五", () => {
  const pos = parseFen(START_FEN);
  const mv = uciToMove("h2e2");
  assert.equal(moveToUci(mv), "h2e2");
  assert.ok(isLegal(pos, mv));
  assert.equal(moveText(pos.board, mv), "炮二平五");
});

check("初始局面走子方是红", () => {
  assert.equal(parseFen(START_FEN).side, RED);
});

// ---------------------------------------------------------------- 记谱（对照 test_notation.py）
const startBoard = parseFen(START_FEN).board;
const notationCases = [
  [[7, 7, 7, 4], "炮二平五"],
  [[7, 1, 7, 4], "炮八平五"],
  [[9, 1, 7, 2], "马八进七"],
  [[9, 7, 7, 6], "马二进三"],
  [[9, 0, 8, 0], "车九进一"],
  [[6, 4, 5, 4], "兵五进一"],
  [[0, 0, 0, 1], "车1平2"],
  [[2, 7, 2, 4], "炮8平5"],
  [[0, 7, 2, 6], "马8进7"],
  [[9, 8, 9, 0], "车一平九"],
];
for (const [mv, expect] of notationCases) {
  check(`记谱 ${mv.join(",")} -> ${expect}`, () => {
    assert.equal(moveText(startBoard, mv), expect);
  });
}

check("人话版记谱：炮二平五", () => {
  assert.equal(movePlain(startBoard, [7, 7, 7, 4]), "红炮：二路 → 五路（横走 3 格）");
});

// 同列双车：前车 / 后车
const two = emptyBoard();
two[0][0] = "k";
two[9][4] = "K";
two[5][0] = "R";
two[7][0] = "R";
for (const [mv, expect] of [
  [[5, 0, 5, 3], "前车平六"],
  [[7, 0, 7, 3], "后车平六"],
  [[5, 0, 4, 0], "前车进一"],
  [[7, 0, 6, 0], "后车进一"],
]) {
  check(`双车 ${mv.join(",")} -> ${expect}`, () => assert.equal(moveText(two, mv), expect));
}

// 帅的进退（红帅在九宫）
const pal = emptyBoard();
pal[0][4] = "k";
pal[8][4] = "K";
check("帅五退一", () => assert.equal(moveText(pal, [8, 4, 9, 4]), "帅五退一"));
check("帅五平六", () => assert.equal(moveText(pal, [8, 4, 8, 3]), "帅五平六"));
pal[9][4] = "K";
check("两帅同列：前帅退一", () => assert.equal(moveText(pal, [8, 4, 9, 4]), "前帅退一"));

// ---------------------------------------------------------------- 规则细节
check("将帅照面判负（同列无子）", () => {
  const b = emptyBoard();
  b[0][4] = "k";
  b[9][4] = "K";
  assert.equal(kingsFacing(b), true);
  assert.equal(inCheck(b, RED), true);
});

check("炮必须隔一个子才能吃", () => {
  const b = emptyBoard();
  b[9][4] = "K";
  b[0][3] = "k"; // 黑将错开一路，避免开局就"照面"
  b[5][0] = "C"; // 红炮
  b[3][0] = "p"; // 炮架（黑卒）
  b[1][0] = "r"; // 炮架后面的目标（黑车）
  const pos = { board: b, side: RED, halfmove: 0, fullmove: 1 };
  const from = (moveMap(pos)["5,0"] || []).map((t) => t.join(","));
  assert.ok(from.includes("1,0"), "隔一个炮架应能打到 1,0 的车");
  assert.ok(!from.includes("3,0"), "炮架本身不能吃");
  assert.ok(from.includes("4,0"), "炮架前的空位可以走");
});

check("马被蹩腿时不能走", () => {
  const b = emptyBoard();
  b[9][4] = "K";
  b[0][4] = "k";
  b[7][4] = "N"; // 红马
  b[6][4] = "P"; // 自己的兵堵在马腿正前方
  const pos = { board: b, side: RED, halfmove: 0, fullmove: 1 };
  const targets = (moveMap(pos)["7,4"] || []).map((t) => t.join(","));
  assert.ok(!targets.includes("5,5"), "马腿被堵，不能跳到 5,5");
  assert.ok(targets.includes("6,6"), "另一条腿没堵，6,6 可以走");
});

check("士兵未过河只能向前", () => {
  const b = emptyBoard();
  b[9][4] = "K";
  b[0][4] = "k";
  b[6][4] = "P";
  const pos = { board: b, side: RED, halfmove: 0, fullmove: 1 };
  const targets = (moveMap(pos)["6,4"] || []).map((t) => t.join(","));
  assert.deepEqual(targets, ["5,4"]);
});

check("不能走出送将的着法", () => {
  // 红帅在中路，黑车在 5 路同一列，中间只隔一个红兵；兵不能横向走开
  const b = emptyBoard();
  b[0][3] = "k";
  b[9][4] = "K";
  b[0][4] = "r"; // 黑车压在红帅同列
  b[5][4] = "P"; // 红兵挡着
  const pos = { board: b, side: RED, halfmove: 0, fullmove: 1 };
  const targets = (moveMap(pos)["5,4"] || []).map((t) => t.join(","));
  assert.deepEqual(targets, ["4,4"], "兵只能往前顶住，不能横走让车将军");
});

check("评估函数零和（开局完全对称 = 0）", () => {
  const b = parseFen(START_FEN).board;
  const red = staticEval(b, RED);
  const black = staticEval(b, BLACK);
  assert.equal(red + black, 0);
  assert.equal(red, 0, "开局双方子力与位置镜像对称，分值应为 0");
});

check("findKing 能找到双方将帅", () => {
  const b = parseFen(START_FEN).board;
  assert.deepEqual(findKing(b, RED), [9, 4]);
  assert.deepEqual(findKing(b, BLACK), [0, 4]);
});

// ---------------------------------------------------------------- 输出
if (fails.length) {
  console.log(`✘ ${fails.length} 项失败 / 共 ${pass + fails.length} 项`);
  for (const f of fails) console.log("  " + f);
  process.exitCode = 1;
} else {
  console.log(`✔ 全部通过（${pass} 项）`);
}
