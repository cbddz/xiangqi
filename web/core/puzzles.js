// 残局闯关题库（对照 app/puzzles.py，由 tools/build_puzzles.py 生成，勿手改 FEN）
//
// - mate: 红方需要几步将死（1 = 一步杀）
// - solution: 引擎给出的首着 UCI，只用于「提示」；
//   判题不比对固定答案，由 local-api 调皮卡鱼实时复核杀势（见 /api/move）。
// - publicList() 只给列表字段，不带 fen/solution/tip（与后端一致，避免直接泄题）。

export const LEVEL_NAME = {
  1: "入门（一步杀）",
  2: "进阶（两步杀）",
  3: "挑战（组合杀）",
};

export const PUZZLES = [
  {
    id: "p01", level: 1, mate: 1, name: "车马炮一步杀",
    fen: "8R/9/4k4/3N5/9/9/9/4C4/9/4K4 w - - 0 1",
    solution: "i9i7",
    tip: "马控退路，炮守中路，车沉底一将就是死。",
  },
  {
    id: "p02", level: 1, mate: 1, name: "马炮一步杀",
    fen: "9/9/4k4/9/4N4/9/9/5C3/9/4K4 w - - 0 1",
    solution: "f2e2",
    tip: "马跳到将门口，炮在后面一线，注意「闷宫」。",
  },
  {
    id: "p03", level: 1, mate: 1, name: "车马一步杀",
    fen: "4k4/N3a4/6R2/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "g7g9",
    tip: "黑方有士守中，先看谁能封住将的退路。",
  },
  {
    id: "p04", level: 3, mate: 3, name: "车马连将成杀",
    fen: "4ka3/4N2R1/9/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "h8h5",
    tip: "马先占住要点，车再连将收网。",
  },
  {
    id: "p05", level: 2, mate: 2, name: "车双炮两步杀",
    fen: "9/4k4/9/4C4/2R6/9/6C2/9/9/4K4 w - - 0 1",
    solution: "g3e3",
    tip: "双炮同线是重炮，车负责封路。",
  },
  {
    id: "p06", level: 2, mate: 2, name: "车双炮两步杀（二）",
    fen: "4k4/9/9/5R3/9/6C2/9/4C4/9/4K4 w - - 0 1",
    solution: "g4e4",
    tip: "重炮中路，车从侧翼配合。",
  },
  {
    id: "p07", level: 3, mate: 3, name: "车马破象入宫",
    fen: "9/9/b3ka3/9/3R5/9/4N4/9/9/4K4 w - - 0 1",
    solution: "d5e5",
    tip: "黑有象守角，先把车压到中路再上马。",
  },
];

const BY_ID = new Map(PUZZLES.map((p) => [p.id, p]));

export function getPuzzle(pid) {
  return BY_ID.get(pid) || null;
}

// 列表题面（对照后端 public_list：不含 fen/solution/tip）
export function publicList() {
  return PUZZLES.map((p) => ({
    id: p.id,
    name: p.name,
    level: p.level,
    level_name: LEVEL_NAME[p.level],
    mate: p.mate,
  }));
}
