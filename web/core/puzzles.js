// 残局闯关题库（对照 app/puzzles.py，由 tools/gen_puzzles.mjs 生成，勿手改 FEN）
//
// - mate: 红方需要几步将死（1 = 一步杀）
// - solution: 求解器给出的首着 UCI，只用于「提示」；
//   判题不比对固定答案，由 local-api 调皮卡鱼实时复核杀势（见 /api/move）。
// - publicList() 只给列表字段，不带 fen/solution/tip（与后端一致，避免直接泄题）。

export const LEVEL_NAME = {
  1: "入门（一步杀）",
  2: "进阶（两步杀）",
  3: "挑战（三步杀）",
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
    id: "p08", level: 1, mate: 1, name: "双车一步杀",
    fen: "4R1R2/9/3k5/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "e9d9",
    tip: "双车错杀：一车控底线，另一车贴身将。",
  },
  {
    id: "p09", level: 1, mate: 1, name: "双车一步杀（二）",
    fen: "9/9/b2k1b2R/1R7/9/9/9/9/9/4K4 w - - 0 1",
    solution: "b6d6",
    tip: "双车错杀：一车控底线，另一车贴身将。",
  },
  {
    id: "p10", level: 1, mate: 1, name: "车马炮一步杀（二）",
    fen: "9/1R3b3/3k4b/6N2/9/2C6/9/9/9/4K4 w - - 0 1",
    solution: "g6f8",
    tip: "车马炮三子配合：车控线、马控点、炮打将。",
  },
  {
    id: "p11", level: 1, mate: 1, name: "车马一步杀（二）",
    fen: "9/9/3kb4/9/9/2R6/8N/9/9/4K4 w - - 0 1",
    solution: "c4d4",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p12", level: 1, mate: 1, name: "车炮一步杀",
    fen: "5b3/9/3k5/9/1R7/9/5C3/9/9/4K4 w - - 0 1",
    solution: "b5d5",
    tip: "炮借子力当炮架，车负责把黑将逼到底线。",
  },
  {
    id: "p13", level: 1, mate: 1, name: "车双炮一步杀",
    fen: "5k3/9/2C5C/9/9/9/8R/9/9/4K4 w - - 0 1",
    solution: "i3f3",
    tip: "重炮中路，车从侧翼配合，黑将无处可躲。",
  },
  {
    id: "p14", level: 1, mate: 1, name: "车马一步杀（三）",
    fen: "1N7/9/b2k1b3/9/9/R8/9/9/9/4K4 w - - 0 1",
    solution: "a4a7",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p04", level: 2, mate: 2, name: "车马连将成杀",
    fen: "4ka3/4N2R1/9/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "h8i8",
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
    id: "p15", level: 2, mate: 2, name: "车马炮两步杀",
    fen: "2R4C1/3kN4/5a3/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "c9c8",
    tip: "车马炮三子配合：车控线、马控点、炮打将。",
  },
  {
    id: "p16", level: 2, mate: 2, name: "双车两步杀",
    fen: "4Ra3/3k5/2R6/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "e9d9",
    tip: "双车错杀：一车控底线，另一车贴身将。",
  },
  {
    id: "p17", level: 2, mate: 2, name: "车马两步杀",
    fen: "R8/2N6/3ka3b/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "a9d9",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p18", level: 2, mate: 2, name: "车双炮两步杀（三）",
    fen: "3a5/1C3k3/CR7/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "b8c8",
    tip: "重炮中路，车从侧翼配合，黑将无处可躲。",
  },
  {
    id: "p19", level: 2, mate: 2, name: "车马炮两步杀（二）",
    fen: "2bka2R1/9/3N4C/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "d7f8",
    tip: "车马炮三子配合：车控线、马控点、炮打将。",
  },
  {
    id: "p20", level: 2, mate: 2, name: "车马两步杀（二）",
    fen: "5k2N/R8/5a3/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "a8a9",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p22", level: 2, mate: 2, name: "车双炮两步杀（四）",
    fen: "3a1k3/2C4R1/4C4/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "c8b8",
    tip: "重炮中路，车从侧翼配合，黑将无处可躲。",
  },
  {
    id: "p23", level: 2, mate: 2, name: "双马两步杀",
    fen: "3a5/5N3/5k1N1/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "f8h9",
    tip: "双马轮番踩点，先把黑将的两个退路堵住。",
  },
  {
    id: "p24", level: 2, mate: 2, name: "车马两步杀（三）",
    fen: "3k5/4R4/4aN3/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "e8c8",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p25", level: 2, mate: 2, name: "车马两步杀（四）",
    fen: "2b6/7R1/2N1ak3/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "h8h6",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p26", level: 2, mate: 2, name: "车马两步杀（五）",
    fen: "9/5a3/3kb1NR1/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "h7h6",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p07", level: 3, mate: 3, name: "车马破象入宫",
    fen: "9/9/b3ka3/9/3R5/9/4N4/9/9/4K4 w - - 0 1",
    solution: "d5d8",
    tip: "黑有象守角，先把车压到中路再上马。",
  },
  {
    id: "p21", level: 3, mate: 3, name: "车兵三步杀",
    fen: "3k5/1PR2a3/b8/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "c8c9",
    tip: "兵别急着冲，先用车把黑将的退路封死。",
  },
  {
    id: "p27", level: 3, mate: 3, name: "马双炮三步杀",
    fen: "4kN3/4a3C/7C1/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "f9g7",
    tip: "马控退路，双炮交替打将，收网很快。",
  },
  {
    id: "p28", level: 3, mate: 3, name: "车马三步杀",
    fen: "5k3/2N6/R3ba3/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "e0f0",
    tip: "车封将门、马控退路，一将一杀，别让黑将出宫。",
  },
  {
    id: "p29", level: 3, mate: 3, name: "马炮三步杀",
    fen: "NC7/3a5/5k3/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "a9b7",
    tip: "马先占要点，炮再从后线打将，注意「闷宫」。",
  },
  {
    id: "p30", level: 3, mate: 3, name: "车炮三步杀",
    fen: "9/1R1a1k3/7C1/9/9/9/9/9/9/4K4 w - - 0 1",
    solution: "b8d8",
    tip: "炮借子力当炮架，车负责把黑将逼到底线。",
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
