# -*- coding: utf-8 -*-
"""对局对象：状态维护、走子、AI 应手、悔棋、终局判定。"""

import uuid

from . import ai_builtin, coach, engine, explain, opening, puzzles, rules, store


def _other(side):
    return rules.opp(side)


class Game:
    def __init__(self, player_side="r", level=2, fen=None, puzzle=None):
        self.id = uuid.uuid4().hex[:12]
        self.pos = rules.parse_fen(fen or rules.START_FEN)
        self.player_side = player_side
        self.level = level
        self.puzzle = puzzle            # 残局闯关时是题库里的那条，普通对局为 None
        self.history = []
        self.status = "playing"
        self.reason = ""
        self.no_capture = 0
        self.rep = {}
        self.ai_engine = None          # "pikafish" / "builtin"
        self._count_rep()

    # ------------------------------------------------------------ 残局闯关
    def reset_puzzle(self):
        """闯关失败：回到题面初始局面，重新来一遍。"""
        if not self.puzzle:
            return
        self.pos = rules.parse_fen(self.puzzle["fen"])
        self.history = []
        self.status = "playing"
        self.reason = ""
        self.no_capture = 0
        self.rep = {}
        self._count_rep()

    # ------------------------------------------------------------ 内部
    def _count_rep(self):
        key = " ".join(rules.to_fen(self.pos).split()[:2])
        self.rep[key] = self.rep.get(key, 0) + 1

    def _rebuild_rep(self):
        self.rep = {}
        for item in self.history:
            key = " ".join(item["fen_after"].split()[:2])
            self.rep[key] = self.rep.get(key, 0) + 1
        self._count_rep()

    def _update_status(self):
        if self.status != "playing":
            return
        legal = rules.legal_moves(self.pos)
        if not legal:
            checking = rules.in_check(self.pos["board"], self.pos["side"])
            self.status = "black_win" if self.pos["side"] == rules.RED else "red_win"
            self.reason = "将死" if checking else "困毙（无子可动）"
            return
        key = " ".join(rules.to_fen(self.pos).split()[:2])
        if self.rep.get(key, 0) >= 3:
            self.status = "draw"
            self.reason = "三次重复局面判和"
            return
        if self.no_capture >= 120:
            self.status = "draw"
            self.reason = "60 回合无吃子判和"

    # ------------------------------------------------------------ 走子
    def play(self, move):
        if self.status != "playing":
            raise ValueError("对局已结束")
        legal = rules.legal_moves(self.pos)
        if move not in legal:
            raise ValueError("非法走法")

        board = self.pos["board"]
        fr, fc, tr, tc = move
        captured = board[tr][tc]
        fen_before = rules.to_fen(self.pos)
        board_before = board
        side = self.pos["side"]
        prev_no_capture = self.no_capture
        nb, cap = rules.apply_move(board, move)

        self.pos = {
            "board": nb,
            "side": _other(side),
            "halfmove": 0 if cap else self.pos.get("halfmove", 0) + 1,
            "fullmove": self.pos.get("fullmove", 1) + (1 if side == rules.RED else 0),
        }
        self.no_capture = 0 if cap else prev_no_capture + 1

        ply = len(self.history) + 1
        self.history.append({
            "ply": ply,
            "turn": (ply + 1) // 2,
            "side": side,
            "move": move,
            "uci": rules.move_to_uci(move),
            "fen_before": fen_before,
            "fen_after": rules.to_fen(self.pos),
            "board_before": board_before,
            "capture": captured,
            # 这步走完是不是给对方将军（前端据此决定弹「吃」还是「将军」，将军优先）
            "check": rules.in_check(nb, rules.opp(side)),
            "no_capture_before": prev_no_capture,
        })
        self._count_rep()
        self._update_status()
        return captured

    # ------------------------------------------------------------ AI
    def ai_move(self):
        """轮到 AI 时走一步，返回走的走法或 None。"""
        if self.status != "playing" or self.pos["side"] == self.player_side:
            return None
        mv = engine.best_move(self.pos, self.level)
        if mv is not None and mv in rules.legal_moves(self.pos):
            self.ai_engine = "pikafish"
        else:
            mv = ai_builtin.choose_move(self.pos, self.level)
            self.ai_engine = "builtin"
        if mv is None:
            self._update_status()
            return None
        self.play(mv)
        return mv

    # ------------------------------------------------------------ 悔棋 / 认输
    def undo(self):
        if not self.history:
            return False
        while self.history:
            item = self.history.pop()
            self.pos = rules.parse_fen(item["fen_before"])
            self.no_capture = item["no_capture_before"]
            if self.pos["side"] == self.player_side:
                break
        self.status = "playing"
        self.reason = ""
        self._rebuild_rep()
        return True

    def resign(self):
        if self.status != "playing":
            return
        self.status = "black_win" if self.player_side == rules.RED else "red_win"
        self.reason = "认输"

    # ------------------------------------------------------------ 输出
    def state(self):
        board = self.pos["board"]
        side = self.pos["side"]
        checking = rules.in_check(board, side)
        king_sq = None
        if checking:
            k = rules.find_king(board, side)
            if k:
                king_sq = [k[0], k[1]]

        last = None
        last_why = None
        if self.history:
            m = self.history[-1]["move"]
            last = {"from": [m[0], m[1]], "to": [m[2], m[3]]}
            last_why = explain.explain(self.history[-1]["board_before"], m)

        if self.status != "playing":
            turn = "over"
        elif side == self.player_side:
            turn = "player"
        else:
            turn = "ai"

        move_texts = []
        for item in self.history:
            m = item["move"]
            move_texts.append({
                "ply": item["ply"],
                "side": item["side"],
                "text": coach.move_text(item["board_before"], m),
                "plain": coach.move_plain(item["board_before"], m),
                "uci": item["uci"],
                # 回放要用：这一步走完之后的局面 + 起点终点（用来高亮最后一手）
                "fen": item["fen_after"],
                "from": [m[0], m[1]],
                "to": [m[2], m[3]],
                "capture": item["capture"],
                "check": item.get("check", False),
            })

        return {
            "id": self.id,
            "fen": rules.to_fen(self.pos),
            "start_fen": self.history[0]["fen_before"] if self.history else rules.to_fen(self.pos),
            "board": board,
            "side": side,
            "player_side": self.player_side,
            "level": self.level,
            "status": self.status,
            "reason": self.reason,
            "turn": turn,
            "in_check": checking,
            "check_square": king_sq,
            "last_move": last,
            "last_why": last_why,
            "legal_by_square": rules.move_map(self.pos) if self.status == "playing" and side == self.player_side else {},
            "move_texts": move_texts,
            "opening": opening.classify([item["move"] for item in self.history]),
            "puzzle": ({"id": self.puzzle["id"], "name": self.puzzle["name"],
                        "level": self.puzzle["level"], "mate": self.puzzle["mate"],
                        "tip": self.puzzle["tip"]} if self.puzzle else None),
            # 还剩几步杀（按"红方走几手"算，不是按着数）：已走 ceil(len/2) 手
            "puzzle_moves_left": (max(0, self.puzzle["mate"] - (len(self.history) + 1) // 2)
                                  if self.puzzle else None),
            "ai_engine": self.ai_engine or ("pikafish" if engine.available() else "builtin"),
            "evaluator": "pikafish" if engine.available() else "static",
        }

    def record(self):
        return {
            "id": self.id,
            "created": store.now_str(),
            "player_side": self.player_side,
            "level": self.level,
            "status": self.status,
            "reason": self.reason,
            "result_text": result_text(self.status, self.player_side, self.reason),
            "moves": [item["uci"] for item in self.history],
            "fen": rules.to_fen(self.pos),
            "ai_engine": self.ai_engine,
        }


def result_text(status, player_side, reason):
    if status == "playing":
        return "进行中"
    if status == "draw":
        return "和棋（%s）" % reason
    winner = "红方" if status == "red_win" else "黑方"
    you = "你" if (status == "red_win") == (player_side == rules.RED) else "AI"
    return "%s胜 —— %s（%s）" % (winner, you, reason)


GAMES = {}


def new_game(player_side="r", level=2):
    g = Game(player_side=player_side, level=level)
    GAMES[g.id] = g
    if player_side == rules.BLACK:      # 玩家执黑，AI 先走
        g.ai_move()
    return g


def get_game(gid):
    g = GAMES.get(gid)
    if g is None:
        raise KeyError("对局不存在或已过期")
    return g


def new_puzzle(pid):
    """残局闯关：从题库的 FEN 起局，红先，AI 只做最佳防守。"""
    p = puzzles.get(pid)
    g = Game(player_side=rules.RED, level=4, fen=p["fen"], puzzle=p)
    GAMES[g.id] = g
    return g
