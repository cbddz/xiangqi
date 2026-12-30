// 残局题库扩容（纯规则求解版，不依赖皮卡鱼）
//
// 为什么改成本地求解：皮卡鱼在稀疏残局上偶尔会长时间不返回（120 秒超时），
// 生成两千个候选就要跑一晚上。杀法本身不复杂，用规则模块自己做「N 步强制将死」
// 搜索反而又快又可复现：搜索到的答案就是答案，不存在"引擎说杀、实际不杀"。
//
// 生成策略：红方 2~3 子贴黑宫撒点，黑方 0~2 个士象守宫；先用「一步杀」暴力筛，
// 再往深处搜 2 步 / 3 步杀。老题目 id 保持不变。
//
// 用法：node tools/gen_puzzles.mjs [--target1 10] [--target2 6] [--target3 6] [--seed 20261230]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  RED, BLACK, emptyBoard, legalMoves, applyMove, inCheck, kingsFacing,
  toFen, moveToUci, parseFen,
} from "../web/core/rules.js";
import { PUZZLES as OLD } from "../web/core/puzzles.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PY_OUT = path.join(ROOT, "app", "puzzles.py");
const JS_OUT = path.join(ROOT, "web", "core", "puzzles.js");

const RED_KING = [9, 4];
const COMBO_NAME = {
  "RN": "车马", "RC": "车炮", "RR": "双车", "NC": "马炮", "RP": "车兵",
  "CC": "双炮", "RNC": "车马炮", "RCC": "车双炮", "NN": "双马", "CP": "炮兵",
  "NCC": "马双炮",
};
const TIP = {
  "车马": "车封将门、马控退路，一将一杀，别让黑将出宫。",
  "车炮": "炮借子力当炮架，车负责把黑将逼到底线。",
  "双车": "双车错杀：一车控底线，另一车贴身将。",
  "马炮": "马先占要点，炮再从后线打将，注意「闷宫」。",
  "车兵": "兵别急着冲，先用车把黑将的退路封死。",
  "双炮": "双炮同线是重炮，前炮打将、后炮封路。",
  "车马炮": "车马炮三子配合：车控线、马控点、炮打将。",
  "车双炮": "重炮中路，车从侧翼配合，黑将无处可躲。",
  "双马": "双马轮番踩点，先把黑将的两个退路堵住。",
  "炮兵": "兵贴身控将，炮在后线打将。",
  "马双炮": "马控退路，双炮交替打将，收网很快。",
};
const LABEL = { 1: "一步杀", 2: "两步杀", 3: "三步杀" };
const ORD = "二三四五六七八九十";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(20261230);

const pick = (arr) => arr[Math.floor(rand() * arr.length)];

function isMate(pos) {
  return inCheck(pos.board, pos.side) && legalMoves(pos).length === 0;
}

function after(board, move, side) {
  return { board: applyMove(board, move).board, side, halfmove: 0, fullmove: 1 };
}

// 这一步走完是不是直接形成将死
function moveMates(board, move) {
  return isMate(after(board, move, BLACK));
}

// 红方是否有「≤n 步」强制将死；只搜将军着法，快很多（残局杀法基本都是连将）
let nodes = 0;
function redMateIn(pos, n) {
  if (n <= 0) return false;
  const moves = legalMoves(pos);
  for (const mv of moves) {
    nodes += 1;
    const np = after(pos.board, mv, BLACK);
    if (moveMates(pos.board, mv)) return true;
    if (n === 1) continue;
    const replies = legalMoves(np);
    if (!replies.length) continue;                  // 已经是困毙，不算杀
    let all = true;
    for (const rep of replies) {
      const np2 = after(np.board, rep, RED);
      if (isMate(np2) && n >= 2) continue;          // 黑方怎么走都被将死
      if (!redMateIn(np2, n - 1)) { all = false; break; }
    }
    if (all) return true;
  }
  return false;
}

function findSolution(pos, n) {
  const moves = legalMoves(pos);
  for (const mv of moves) {
    if (moveMates(pos.board, mv)) return n === 1 ? mv : null;
    if (n === 1) continue;
    const np = after(pos.board, mv, BLACK);
    const replies = legalMoves(np);
    if (!replies.length) continue;
    let all = true;
    for (const rep of replies) {
      const np2 = after(np.board, rep, RED);
      if (isMate(np2)) continue;
      if (!redMateIn(np2, n - 1)) { all = false; break; }
    }
    if (all) return mv;
  }
  return null;
}

function buildPosition(combo, maxRow, defenders) {
  const board = emptyBoard();
  board[RED_KING[0]][RED_KING[1]] = "K";
  const bk = [Math.floor(rand() * 3), pick([3, 4, 5])];
  board[bk[0]][bk[1]] = "k";
  const taken = new Set([bk.join(",")]);
  for (const ch of combo) {
    let r;
    let c;
    do {
      r = Math.floor(rand() * (maxRow + 1));
      c = Math.floor(rand() * 9);
    } while (taken.has(r + "," + c) || (r === RED_KING[0] && c === RED_KING[1]));
    taken.add(r + "," + c);
    board[r][c] = ch;
  }
  const palace = [];
  for (let r = 0; r < 3; r += 1) for (const c of [3, 4, 5]) if (!board[r][c]) palace.push([r, c]);
  const ele = [[0, 2], [0, 6], [2, 0], [2, 4], [2, 8]].filter(([r, c]) => !board[r][c]);
  for (let i = 0; i < defenders; i += 1) {
    const pool = i % 2 === 0 ? palace : ele;
    if (!pool.length) break;
    const [r, c] = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    board[r][c] = i % 2 === 0 ? "a" : "b";
  }
  if (kingsFacing(board)) return null;
  const pos = { board, side: RED, halfmove: 0, fullmove: 1 };
  if (inCheck(board, BLACK)) return null;           // 起手就被将军，不成题
  if (!legalMoves(pos).length) return null;
  return pos;
}

function emit(rows) {
  const py = [
    "# -*- coding: utf-8 -*-",
    '"""残局闯关题库（每道都经规则求解器走完整条杀路验证：最后一步是将死）。',
    "",
    "由 tools/gen_puzzles.mjs 生成，不要手改 FEN；要加题请改脚本再重跑。",
    "- mate    : 红方需要几步将死（1 = 一步杀）",
    "- solution: 求解器给出的首着（只用于「提示」，判题靠引擎实时复核）",
    '"""',
    "",
    "PUZZLES = [",
  ];
  for (const p of rows) {
    py.push("    {");
    py.push(`        "id": "${p.id}", "level": ${p.level}, "mate": ${p.mate}, "name": "${p.name}",`);
    py.push(`        "fen": "${p.fen}",`);
    py.push(`        "solution": "${p.solution}",`);
    py.push(`        "tip": "${p.tip}",`);
    py.push("    },");
  }
  py.push(
    "]", "", 'BY_ID = {p["id"]: p for p in PUZZLES}', "",
    "", 'LEVEL_NAME = {1: "入门（一步杀）", 2: "进阶（两步杀）", 3: "挑战（三步杀）"}',
    "", "",
    "def public_list():",
    '    """给前端的题面（不含解法）。"""',
    "    return [{",
    '        "id": p["id"], "name": p["name"], "level": p["level"],',
    '        "level_name": LEVEL_NAME[p["level"]], "mate": p["mate"],',
    "    } for p in PUZZLES]", "",
    "",
    "def get(pid):",
    "    p = BY_ID.get(pid)",
    "    if p is None:",
    '        raise KeyError("没有这道题")',
    "    return p", "",
  );
  fs.writeFileSync(PY_OUT, py.join("\n"), "utf8");

  const js = [
    "// 残局闯关题库（对照 app/puzzles.py，由 tools/gen_puzzles.mjs 生成，勿手改 FEN）",
    "//",
    "// - mate: 红方需要几步将死（1 = 一步杀）",
    "// - solution: 求解器给出的首着 UCI，只用于「提示」；",
    "//   判题不比对固定答案，由 local-api 调皮卡鱼实时复核杀势（见 /api/move）。",
    "// - publicList() 只给列表字段，不带 fen/solution/tip（与后端一致，避免直接泄题）。",
    "",
    "export const LEVEL_NAME = {",
    '  1: "入门（一步杀）",',
    '  2: "进阶（两步杀）",',
    '  3: "挑战（三步杀）",',
    "};",
    "",
    "export const PUZZLES = [",
  ];
  for (const p of rows) {
    js.push("  {");
    js.push(`    id: "${p.id}", level: ${p.level}, mate: ${p.mate}, name: "${p.name}",`);
    js.push(`    fen: "${p.fen}",`);
    js.push(`    solution: "${p.solution}",`);
    js.push(`    tip: "${p.tip}",`);
    js.push("  },");
  }
  js.push(
    "];", "",
    "const BY_ID = new Map(PUZZLES.map((p) => [p.id, p]));",
    "",
    "export function getPuzzle(pid) {",
    "  return BY_ID.get(pid) || null;",
    "}", "",
    "// 列表题面（对照后端 public_list：不含 fen/solution/tip）",
    "export function publicList() {",
    "  return PUZZLES.map((p) => ({",
    "    id: p.id,",
    "    name: p.name,",
    "    level: p.level,",
    "    level_name: LEVEL_NAME[p.level],",
    "    mate: p.mate,",
    "  }));",
    "}", "",
  );
  fs.writeFileSync(JS_OUT, js.join("\n"), "utf8");
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (flag, dft) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? Number(argv[i + 1]) : dft;
  };
  const targets = { 1: arg("--target1", 10), 2: arg("--target2", 6), 3: arg("--target3", 6) };
  rand = mulberry32(arg("--seed", 20261230));

  const rows = OLD.map((p) => ({ ...p }));
  const combos = Object.keys(COMBO_NAME);

  // ---- 先把已有题目的难度标注重算一遍（全宽搜索才是真难度；只搜将军着法会低估）
  const relabel = () => {
    for (const p of rows) {
      const pos = parseFen(p.fen);
      let found = null;
      for (let n = 1; n <= 3; n += 1) {
        if (!redMateIn(pos, n)) continue;
        const sol = findSolution(pos, n);
        if (sol) found = { mate: n, sol: moveToUci(sol) };
        break;
      }
      if (found) {
        if (found.mate !== p.mate) console.log(`  ~ ${p.id} 难度修正 ${p.mate} -> ${found.mate}`);
        p.mate = found.mate;
        p.level = found.mate;
        p.solution = found.sol;
      }
    }
    // 名字里的「一步杀 / 两步杀 / 三步杀」跟着 mate 改名，并重新排（一）（二）
    const counters = new Map();
    for (const p of rows) {
      const hasLabel = [1, 2, 3].some((n) => p.name.includes(LABEL[n]));
      if (!hasLabel) continue;
      let stem = p.name.replace(/（.*）$/, "");
      for (const n of [1, 2, 3]) {
        const i = stem.indexOf(LABEL[n]);
        if (i >= 0) { stem = stem.slice(0, i); break; }
      }
      const key = stem + LABEL[p.mate];
      const k = counters.get(key) || 0;
      counters.set(key, k + 1);
      p.name = key + (k ? `（${ORD[k - 1]}）` : "");
    }
  };
  relabel();

  const have = { 1: 0, 2: 0, 3: 0 };
  for (const p of rows) have[p.level] += 1;
  const seen = new Set(rows.map((p) => p.fen));
  console.log(`已有 ${rows.length} 道，目标 ${targets[1]}/${targets[2]}/${targets[3]}`);

  const add = (comboKey, fen, mate, sol) => {
    const stem = COMBO_NAME[comboKey];
    const same = rows.filter((p) => p.name.startsWith(stem + LABEL[mate])).length;
    const name = stem + LABEL[mate] + (same ? `（${ORD[same - 1]}）` : "");
    rows.push({
      id: `p${String(rows.length + 1).padStart(2, "0")}`,
      level: mate, mate, name, fen, solution: sol,
      tip: TIP[stem] || "先把黑将的退路封死，再找将。",
    });
    seen.add(fen);
    have[mate] += 1;
    console.log(`  + ${name}  ${fen}  ${sol}`);
  };

  // 一步杀：贴宫撒点，暴力验证
  let tries = 0;
  const budget1 = 60000;
  while (have[1] < targets[1] && tries < budget1) {
    tries += 1;
    const combo = pick(combos);
    const pos = buildPosition(combo, 6, pick([0, 1, 1, 2]));
    if (!pos) continue;
    const fen = toFen(pos);
    if (seen.has(fen)) continue;
    const mv = findSolution(pos, 1);
    if (!mv) continue;
    add(combo, fen, 1, moveToUci(mv));
  }
  console.log(`一步杀：尝试 ${tries} 次，现有 ${have[1]}`);

  // 两步 / 三步杀：撒在黑宫里，按 n=2,3 依次求解
  tries = 0;
  const budgetDeep = 40000;
  while ((have[2] < targets[2] || have[3] < targets[3]) && tries < budgetDeep) {
    tries += 1;
    const combo = pick(combos);
    const pos = buildPosition(combo, 2, pick([1, 1, 2]));
    if (!pos) continue;
    const fen = toFen(pos);
    if (seen.has(fen)) continue;
    nodes = 0;
    let mate = 0;
    let sol = null;
    // 先算「真实最少几步」，再决定要不要收：不能因为目标名额满了就把它硬标成三步杀
    for (let n = 1; n <= 3; n += 1) {
      if (!redMateIn(pos, n)) continue;
      const s = findSolution(pos, n);
      if (s) { mate = n; sol = s; }
      break;
    }
    if (!mate || mate === 1 || !sol) continue;
    if (have[mate] >= targets[mate]) continue;
    add(combo, fen, mate, moveToUci(sol));
    if (tries % 200 === 0) console.log(`  ...尝试 ${tries} 次，现有 ${have[2]}/${have[3]}`);
  }

  rows.sort((a, b) => a.level - b.level || a.id.localeCompare(b.id));
  emit(rows);
  console.log(`完成：共 ${rows.length} 道；一步 ${have[1]} / 两步 ${have[2]} / 三步 ${have[3]}`);
}

main();
