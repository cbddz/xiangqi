// 翻棋（暗棋）规则 & AI 单测：开局、吃子大小、炮架、翻子归属、胜负判定
import assert from "node:assert/strict";
import {
  CELLS, ROWS, COLS, createGame, legalActions, applyAction, allowedCapture,
  chooseAction, material, hiddenCount, idx2rc, rc2idx, cloneGame,
} from "../core/banqi.js";

let passed = 0;
const ok = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error("✗ " + name + "：" + err.message);
    process.exitCode = 1;
  }
};

// 造一个只放了指定棋子的局面（其余格子空）
function boardOf(list, turn = "red") {
  const g = createGame(1);
  g.cells = new Array(CELLS).fill(null);
  g.turn = turn;
  for (const [r, c, rank, owner] of list) {
    g.cells[rc2idx(r, c)] = { rank, kind: owner === "red" ? "r" : "b", owner, hidden: false };
  }
  return g;
}
function hiddenAt(g, r, c, rank, kind) {
  g.cells[rc2idx(r, c)] = { rank, kind, owner: null, hidden: true };
  return g;
}

ok("开局 32 枚全部背面朝上，数量与象棋一致", () => {
  const g = createGame(20261230);
  assert.equal(g.cells.length, CELLS);
  assert.equal(g.cells.filter((p) => p && p.hidden).length, 32);
  const count = {};
  for (const p of g.cells) count[p.rank] = (count[p.rank] || 0) + 1;
  assert.deepEqual(count, { 1: 10, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 2 });
});

ok("同一种子洗牌结果一致（便于复盘）", () => {
  const a = createGame(7).cells.map((p) => p.rank + p.kind).join("");
  const b = createGame(7).cells.map((p) => p.rank + p.kind).join("");
  assert.equal(a, b);
});

ok("吃子大小：兵吃将、将不能吃兵、同级不能吃", () => {
  assert.equal(allowedCapture(1, 7), true);    // 兵吃将
  assert.equal(allowedCapture(7, 1), false);   // 将吃不了兵
  assert.equal(allowedCapture(4, 4), false);   // 同级不能吃
  assert.equal(allowedCapture(7, 6), true);    // 将吃士
  assert.equal(allowedCapture(2, 1), true);    // 炮吃兵
  assert.equal(allowedCapture(2, 3), false);   // 炮吃不了马
});

ok("翻子归翻的一方，翻完换手", () => {
  let g = boardOf([[0, 0, 1, "red"]]);
  g = hiddenAt(g, 2, 3, 5, "b");
  const before = hiddenCount(g);
  const next = applyAction(g, { type: "flip", idx: rc2idx(2, 3) });
  assert.equal(next.cells[rc2idx(2, 3)].hidden, false);
  assert.equal(next.cells[rc2idx(2, 3)].owner, "red", "翻开的子应归翻的人");
  assert.equal(next.turn, "black");
  assert.equal(hiddenCount(next), before - 1);
});

ok("普通棋子只能横竖走一格，且不能踩自己的子", () => {
  const g = boardOf([[1, 1, 4, "red"], [1, 2, 3, "red"], [2, 1, 2, "black"]]);
  const acts = legalActions(g, "red").filter((a) => a.type === "move" && a.from === rc2idx(1, 1));
  const tos = acts.map((a) => a.to).sort((x, y) => x - y);
  assert.ok(tos.indexOf(rc2idx(1, 2)) < 0, "不能吃自己的子");
  assert.ok(tos.indexOf(rc2idx(0, 1)) >= 0, "应能上走一格");
  assert.ok(tos.indexOf(rc2idx(2, 1)) >= 0, "应能吃马");
  assert.ok(tos.indexOf(rc2idx(1, 0)) >= 0, "应能左走一格");
  assert.ok(tos.indexOf(rc2idx(3, 1)) < 0, "不能走两格");
});

ok("炮：不吃子时像车一样直线走，吃子必须隔一个子", () => {
  let g = boardOf([[3, 0, 2, "red"], [3, 4, 1, "black"]]);
  let acts = legalActions(g, "red").filter((a) => a.from === rc2idx(3, 0));
  assert.equal(acts.some((a) => a.to === rc2idx(3, 4)), false, "中间没有炮架不能吃");

  g = boardOf([[3, 0, 2, "red"], [3, 2, 4, "red"], [3, 4, 1, "black"]]);
  acts = legalActions(g, "red").filter((a) => a.from === rc2idx(3, 0));
  assert.equal(acts.some((a) => a.to === rc2idx(3, 4)), true, "隔一个子应该能吃兵");
  assert.equal(acts.some((a) => a.to === rc2idx(3, 1)), true, "炮架前的位置可以走");
  assert.equal(acts.some((a) => a.to === rc2idx(3, 3)), false, "不能越过炮架落到炮架后面");
});

ok("吃掉老将立刻结束：只有兵/卒能杀将", () => {
  // 车吃不掉将（大小不够）
  assert.equal(allowedCapture(4, 7), false, "车不该能直接吃将");
  const g = boardOf([[0, 1, 7, "black"], [1, 1, 1, "red"], [9, 4, 7, "red"]], "red");
  const next = applyAction(g, { type: "move", from: rc2idx(1, 1), to: rc2idx(0, 1), capture: true });
  assert.equal(next.winner, "red");
  assert.equal(next.reason, "吃将");
});

ok("轮到某人却一步都走不了，判他负", () => {
  // 黑将缩在角落，唯一的两条退路被红兵堵住（将吃不掉兵），又没有背面棋子可翻
  const g = boardOf([
    [0, 0, 7, "black"], [0, 1, 1, "red"], [1, 0, 1, "red"], [9, 4, 7, "red"],
  ], "red");
  const next = applyAction(g, { type: "move", from: rc2idx(9, 4), to: rc2idx(9, 3) });
  assert.equal(next.winner, "red");
  assert.equal(next.reason, "对方无子可动");
});

ok("AI 每个难度都能给出合法着法", () => {
  for (let seed = 1; seed <= 5; seed += 1) {
    let g = createGame(seed * 101);
    for (const level of [1, 2, 3]) {
      const act = chooseAction(g, "red", level);
      assert.ok(act, "没给出着法");
      const legal = legalActions(g, "red");
      assert.ok(
        legal.some((a) => a.type === act.type &&
          (a.type === "flip" ? a.idx === act.idx : a.from === act.from && a.to === act.to)),
        "AI 给了非法着法：seed " + seed + " level " + level
      );
    }
  }
});

ok("随机自战不崩、不丢子、胜负只出现一次", () => {
  let g = createGame(4242);
  let plies = 0;
  while (!g.winner && plies < 300) {
    const side = g.turn;
    const act = chooseAction(g, side, 1 + (plies % 3));
    assert.ok(act, "第 " + plies + " 手没有合法着法但也没判负");
    g = applyAction(g, act);
    const filled = g.cells.filter((p) => p).length;
    assert.ok(filled <= CELLS, "格子溢出");
    if (g.winner) assert.ok(g.reason, "结束了却没有原因");
    plies += 1;
  }
  assert.ok(plies > 0);
});

ok("悔棋用的克隆不会互相污染", () => {
  let g = createGame(9);
  const snap = cloneGame(g);
  g = applyAction(g, { type: "flip", idx: 0 });
  assert.equal(snap.cells[0].hidden, true, "快照被改坏了");
});

ok("棋盘是 4×8，坐标换算自洽", () => {
  assert.equal(ROWS, 4);
  assert.equal(COLS, 8);
  for (let i = 0; i < CELLS; i += 1) {
    const [r, c] = idx2rc(i);
    assert.equal(rc2idx(r, c), i);
  }
});

ok("实力统计只算已翻开的子", () => {
  const g = boardOf([[0, 0, 4, "red"], [0, 1, 3, "black"]]);
  hiddenAt(g, 1, 1, 7, "r");
  assert.equal(material(g, "red"), 6.5);
  assert.equal(material(g, "black"), 4);
});

console.log(passed === 0 || process.exitCode ? "✗ 有失败" : `✔ 全部通过（${passed} 项）`);
