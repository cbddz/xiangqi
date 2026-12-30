// 翻棋（暗棋）页面：棋盘渲染 + 交互 + 电脑应手
import {
  ROWS, COLS, CELLS, RANK_NAME, SIDE_NAME, other, idx2rc, rc2idx,
  createGame, cloneGame, legalActions, applyAction, allowedCapture,
  chooseAction, hiddenCount, material,
} from "../core/banqi.js";

const $ = (id) => document.getElementById(id);
const board = $("bqBoard");
const statusEl = $("bqStatus");
const infoEl = $("bqInfo");
const levelSel = $("bqLevel");

const PLAYER = "red";       // 你永远执红，电脑执黑（棋子归属只看是谁翻开的）
const AI = "black";

let G = createGame();
let history = [];           // 悔棋用的状态栈
let selected = null;
let targets = [];
let thinking = false;
let over = false;

// ---------------------------------------------------------------- 渲染
function cellHtml(p, i) {
  const [r, c] = idx2rc(i);
  const cls = ["bq-cell"];
  if (p) {
    if (p.hidden) {
      cls.push("bq-hidden");
    } else {
      cls.push("bq-piece", p.owner === "red" ? "bq-red" : "bq-black");
      if (selected === i) cls.push("bq-sel");
      if (G.last && G.last.action && G.last.action.to === i) cls.push("bq-last");
    }
  } else {
    cls.push("bq-empty");
  }
  if (targets.indexOf(i) >= 0) cls.push("bq-target");
  const label = p ? (p.hidden ? "背面棋子" : RANK_NAME[p.kind][p.rank] + (p.owner === "red" ? "（你）" : "（电脑）")) : "空";
  const text = p ? (p.hidden ? "" : RANK_NAME[p.kind][p.rank]) : "";
  return `<button type="button" class="${cls.join(" ")}" data-idx="${i}"
    aria-label="第 ${r + 1} 行第 ${c + 1} 列 ${label}">${text}</button>`;
}

function render() {
  const parts = [];
  for (let i = 0; i < CELLS; i += 1) parts.push(cellHtml(G.cells[i], i));
  board.innerHTML = parts.join("");
  renderStatus();
  renderInfo();
}

function renderStatus() {
  if (over) return;
  if (thinking) {
    statusEl.textContent = "电脑在翻棋…";
    return;
  }
  if (G.winner) {
    statusEl.textContent = (G.winner === PLAYER ? "你赢了！" : "电脑赢了") +
      (G.reason ? "（" + G.reason + "）" : "");
    return;
  }
  if (G.turn === PLAYER) {
    statusEl.textContent = selected
      ? "选中了 " + RANK_NAME[G.cells[selected].kind][G.cells[selected].rank] + "，点亮点走子，或直接点另一枚自己的子"
      : "轮到你：翻一枚背面棋子，或点自己的棋子走一步";
  } else {
    statusEl.textContent = "轮到电脑";
  }
}

function renderInfo() {
  const mine = material(G, PLAYER);
  const theirs = material(G, AI);
  const myCount = G.cells.filter((p) => p && !p.hidden && p.owner === PLAYER).length;
  const aiCount = G.cells.filter((p) => p && !p.hidden && p.owner === AI).length;
  infoEl.innerHTML =
    `<div class="bq-row"><span>你</span><b>${myCount} 子 · 力 ${mine.toFixed(1)}</b></div>` +
    `<div class="bq-row"><span>电脑</span><b>${aiCount} 子 · 力 ${theirs.toFixed(1)}</b></div>` +
    `<div class="bq-row"><span>未翻开</span><b>${hiddenCount(G)} 枚</b></div>` +
    (G.winner ? `<div class="bq-row bq-over">${G.winner === PLAYER ? "这盘你赢" : "这盘电脑赢"} · ${G.reason}</div>` : "");
}

// ---------------------------------------------------------------- 交互
function myTargets(from) {
  return legalActions(G, PLAYER)
    .filter((a) => a.type === "move" && a.from === from)
    .map((a) => a.to);
}

function doAction(action) {
  history.push(cloneGame(G));
  G = applyAction(G, action);
  selected = null;
  targets = [];
  if (G.winner) over = true;
  render();
}

function clickCell(i) {
  if (thinking || G.winner || G.turn !== PLAYER) return;
  const p = G.cells[i];

  // 1）点空位/吃子：落在选中棋子的合法落点上
  if (selected !== null && targets.indexOf(i) >= 0) {
    doAction({ type: "move", from: selected, to: i, capture: !!G.cells[i] });
    maybeAi();
    return;
  }

  // 2）点背面棋子：翻子
  if (p && p.hidden) {
    doAction({ type: "flip", idx: i });
    maybeAi();
    return;
  }

  // 3）点自己的棋子：选中 / 取消
  if (p && p.owner === PLAYER) {
    if (selected === i) {
      selected = null;
      targets = [];
    } else {
      selected = i;
      targets = myTargets(i);
    }
    render();
    return;
  }

  // 4）点到别人的子或不相干的格子：只提示，不弹窗
  if (p && !p.hidden) {
    statusEl.textContent = "这枚是" + (p.owner === AI ? "电脑的" : "你的") +
      RANK_NAME[p.kind][p.rank] + "，不能这么点";
    selected = null;
    targets = [];
    render();
  }
}

function maybeAi() {
  if (G.winner || over) return;
  const level = parseInt(levelSel.value, 10) || 2;
  thinking = true;
  renderStatus();
  const delay = 380 + Math.random() * 320;     // 给一点"在想"的停顿，别秒回
  setTimeout(() => {
    const act = chooseAction(G, AI, level);
    if (act) {
      history.push(cloneGame(G));
      G = applyAction(G, act);
      selected = null;
      targets = [];
      if (G.winner) over = true;
    }
    thinking = false;
    render();
  }, delay);
}

// ---------------------------------------------------------------- 按钮
function newGame() {
  G = createGame();
  history = [];
  selected = null;
  targets = [];
  thinking = false;
  over = false;
  render();
}

function undo() {
  if (thinking) return;
  // 退回到上一个轮到你的时候（通常退两步：电脑一步 + 你一步）
  let steps = 0;
  while (history.length && steps < 2) {
    G = history.pop();
    steps += 1;
    if (G.turn === PLAYER) break;
  }
  selected = null;
  targets = [];
  over = !!G.winner;
  G.winner = G.winner || null;
  render();
}

board.addEventListener("click", (e) => {
  const btn = e.target.closest(".bq-cell");
  if (!btn) return;
  clickCell(parseInt(btn.dataset.idx, 10));
});
$("bqNew").addEventListener("click", newGame);
$("bqUndo").addEventListener("click", undo);
levelSel.addEventListener("change", () => {
  statusEl.textContent = "电脑棋力已切换：" + levelSel.options[levelSel.selectedIndex].text;
});

render();
