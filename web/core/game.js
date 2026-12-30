// 对局对象（对照 app/game.py）：状态维护、走子、AI 应手、悔棋、终局判定

import {
  RED, BLACK, START_FEN, parseFen, toFen, legalMoves, applyMove, inCheck,
  findKing, moveMap, moveToUci, opp,
} from "./rules.js";
import { chooseMove } from "./ai.js";
import { explain } from "./explain.js";
import { classify } from "./opening.js";
import { moveText, movePlain } from "./notation.js";

function randomId() {
  return Math.random().toString(16).slice(2, 14).padEnd(12, "0");
}

export class Game {
  constructor(playerSide = "r", level = 2, fen = null) {
    this.id = randomId();
    this.pos = parseFen(fen || START_FEN);
    this.player_side = playerSide;
    this.level = level;
    this.history = [];
    this.status = "playing";
    this.reason = "";
    this.no_capture = 0;
    this.rep = {};
    this.ai_engine = null;
    // 残局闯关：puzzle 为题目元信息（null = 普通对局），puzzle_moves_left 为引擎复核的剩余杀步
    this.puzzle = null;
    this.puzzle_moves_left = null;
    // 由外层（local-api）注入的异步选点函数：接了皮卡鱼 WASM 就用引擎，没接就用内置 AI
    // 签名：(pos, level) => Promise<move | null>
    this.pickMove = null;
    this.countRep();
  }

  // ---------------------------------------------------------------- 内部
  countRep() {
    const key = toFen(this.pos).split(/\s+/).slice(0, 2).join(" ");
    this.rep[key] = (this.rep[key] || 0) + 1;
  }

  rebuildRep() {
    this.rep = {};
    for (const item of this.history) {
      const key = item.fen_after.split(/\s+/).slice(0, 2).join(" ");
      this.rep[key] = (this.rep[key] || 0) + 1;
    }
    this.countRep();
  }

  // 残局走错后整题重置：回到初始 FEN、清空历史与终局状态（保留同一局 id 和题目信息）
  loadFen(fen) {
    this.pos = parseFen(fen);
    this.history = [];
    this.status = "playing";
    this.reason = "";
    this.no_capture = 0;
    this.rep = {};
    this.countRep();
  }

  updateStatus() {
    if (this.status !== "playing") return;
    if (legalMoves(this.pos).length === 0) {
      const checking = inCheck(this.pos.board, this.pos.side);
      this.status = this.pos.side === RED ? "black_win" : "red_win";
      this.reason = checking ? "将死" : "困毙（无子可动）";
      return;
    }
    const key = toFen(this.pos).split(/\s+/).slice(0, 2).join(" ");
    if ((this.rep[key] || 0) >= 3) {
      this.status = "draw";
      this.reason = "三次重复局面判和";
      return;
    }
    if (this.no_capture >= 120) {
      this.status = "draw";
      this.reason = "60 回合无吃子判和";
    }
  }

  // ---------------------------------------------------------------- 走子
  play(move) {
    if (this.status !== "playing") throw new Error("对局已结束");
    const legal = legalMoves(this.pos);
    if (!legal.some((m) => m[0] === move[0] && m[1] === move[1] && m[2] === move[2] && m[3] === move[3])) {
      throw new Error("非法走法");
    }

    const board = this.pos.board;
    const [, , tr, tc] = move;
    const captured = board[tr][tc];
    const fenBefore = toFen(this.pos);
    const boardBefore = board;
    const side = this.pos.side;
    const prevNoCapture = this.no_capture;
    const { board: nb, cap } = applyMove(board, move);

    this.pos = {
      board: nb,
      side: opp(side),
      halfmove: cap ? 0 : (this.pos.halfmove || 0) + 1,
      fullmove: (this.pos.fullmove || 1) + (side === RED ? 1 : 0),
    };
    this.no_capture = cap ? 0 : prevNoCapture + 1;

    const ply = this.history.length + 1;
    this.history.push({
      ply,
      turn: Math.floor((ply + 1) / 2),
      side,
      move,
      uci: moveToUci(move),
      fen_before: fenBefore,
      fen_after: toFen(this.pos),
      board_before: boardBefore,
      capture: captured,
      // 这步走完是不是给对方将军（前端据此决定弹「吃」还是「将军」，将军优先）
      check: inCheck(nb, opp(side)),
      no_capture_before: prevNoCapture,
    });
    this.countRep();
    this.updateStatus();
    return captured;
  }

  // ---------------------------------------------------------------- AI
  aiMove() {
    // 让出一帧再算：先让落子动画画出来，再做搜索，避免"点完卡一下"
    return new Promise((resolve) => {
      if (this.status !== "playing" || this.pos.side === this.player_side) return resolve(null);
      setTimeout(async () => {
        let mv = null;
        if (this.pickMove) {
          try {
            mv = await this.pickMove(this.pos, this.level);
          } catch (e) {
            mv = null; // 引擎出错就回落内置 AI，绝不让对局卡死
          }
        }
        if (!mv) mv = chooseMove(this.pos, this.level);
        if (!mv) {
          this.updateStatus();
          return resolve(null);
        }
        try {
          this.play(mv);
        } catch (e) {
          this.updateStatus();
          return resolve(null);
        }
        resolve(mv);
      }, 40);
    });
  }

  // ---------------------------------------------------------------- 悔棋 / 认输
  undo() {
    if (!this.history.length) return false;
    while (this.history.length) {
      const item = this.history.pop();
      this.pos = parseFen(item.fen_before);
      this.no_capture = item.no_capture_before;
      if (this.pos.side === this.player_side) break;
    }
    this.status = "playing";
    this.reason = "";
    this.rebuildRep();
    return true;
  }

  resign() {
    if (this.status !== "playing") return;
    this.status = this.player_side === RED ? "black_win" : "red_win";
    this.reason = "认输";
  }

  // ---------------------------------------------------------------- 输出（字段与后端 state() 一一对应）
  state() {
    const board = this.pos.board;
    const side = this.pos.side;
    const checking = inCheck(board, side);
    let kingSq = null;
    if (checking) {
      const k = findKing(board, side);
      if (k) kingSq = [k[0], k[1]];
    }

    let last = null;
    let lastWhy = null;
    if (this.history.length) {
      const m = this.history[this.history.length - 1].move;
      last = { from: [m[0], m[1]], to: [m[2], m[3]] };
      lastWhy = explain(this.history[this.history.length - 1].board_before, m);
    }

    const turn =
      this.status !== "playing" ? "over" : side === this.player_side ? "player" : "ai";

    const moveTexts = this.history.map((item) => {
      const m = item.move;
      return {
        ply: item.ply,
        side: item.side,
        text: moveText(item.board_before, m),
        plain: movePlain(item.board_before, m),
        uci: item.uci,
        fen: item.fen_after,
        from: [m[0], m[1]],
        to: [m[2], m[3]],
        capture: item.capture,
        check: item.check,
      };
    });

    return {
      id: this.id,
      fen: toFen(this.pos),
      start_fen: this.history.length ? this.history[0].fen_before : toFen(this.pos),
      board,
      side,
      player_side: this.player_side,
      level: this.level,
      status: this.status,
      reason: this.reason,
      turn,
      in_check: checking,
      check_square: kingSq,
      last_move: last,
      last_why: lastWhy,
      legal_by_square:
        this.status === "playing" && side === this.player_side ? moveMap(this.pos) : {},
      move_texts: moveTexts,
      opening: classify(this.history.map((h) => h.move)),
      puzzle: this.puzzle
        ? {
            id: this.puzzle.id,
            name: this.puzzle.name,
            level: this.puzzle.level,
            mate: this.puzzle.mate,
            tip: this.puzzle.tip,
          }
        : null,
      puzzle_moves_left: this.puzzle_moves_left,
      ai_engine: this.ai_engine || "builtin",
      evaluator: "static",
    };
  }

  record() {
    return {
      id: this.id,
      created: new Date().toISOString().replace("T", " ").slice(0, 19),
      player_side: this.player_side,
      level: this.level,
      status: this.status,
      reason: this.reason,
      result_text: resultText(this.status, this.player_side, this.reason),
      moves: this.history.map((item) => item.uci),
      fen: toFen(this.pos),
      ai_engine: this.ai_engine || "builtin",
    };
  }
}

export function resultText(status, playerSide, reason) {
  if (status === "playing") return "进行中";
  if (status === "draw") return `和棋（${reason}）`;
  const winner = status === "red_win" ? "红方" : "黑方";
  const you = status === "red_win" === (playerSide === RED) ? "你" : "AI";
  return `${winner}胜 —— ${you}（${reason}）`;
}

export const GAMES = new Map();

export async function newGame(playerSide = "r", level = 2) {
  const g = new Game(playerSide, level);
  GAMES.set(g.id, g);
  if (playerSide === BLACK) await g.aiMove(); // 玩家执黑，AI 先走
  return g;
}

export function getGame(gid) {
  const g = GAMES.get(gid);
  if (!g) throw new Error("对局不存在或已过期");
  return g;
}
