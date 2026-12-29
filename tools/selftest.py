# -*- coding: utf-8 -*-
"""规则模块自检：跑法、终局、FEN 往返。用法：python tools/selftest.py"""

import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import ai_builtin, rules  # noqa: E402


def test_start_position():
    pos = rules.parse_fen(rules.START_FEN)
    assert rules.to_fen(pos) == rules.START_FEN, "FEN 往返不一致"
    n = len(rules.legal_moves(pos))
    print("初始局面合法走法数：", n)
    assert n == 44, "初始局面应为 44 步，实际 %d" % n


def test_blocked_moves():
    # 开局时红马被自家兵挡住马腿？实际可以走 b0c2 / h0g2 两处
    pos = rules.parse_fen(rules.START_FEN)
    moves = rules.legal_moves(pos)
    assert (9, 1, 7, 2) in moves, "红马 b0→c2 应合法"
    assert (9, 0, 8, 0) in moves, "红车直线应可走"
    assert (9, 0, 6, 0) not in moves, "红车被自家兵挡住，不应穿越"


def test_cannon_capture():
    # 炮吃子必须隔一个炮架
    fen = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"
    pos = rules.parse_fen(fen)
    moves = rules.legal_moves(pos)
    # 红炮 b2 可以平移到 e2（空线），但不能直接吃子
    assert (7, 1, 7, 4) in moves


def test_check_detection():
    # 红车在 e 线上直接将军黑将
    fen = "4k4/9/9/9/9/9/9/9/9/4K3R w - - 0 1"
    pos = rules.parse_fen(fen)
    assert rules.in_check(pos["board"], rules.BLACK), "黑方应被将军"


def test_flying_general():
    # 将帅同列无遮挡 → 该局面非法，红方任何让它们照面的走法都非法
    fen = "4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1"
    pos = rules.parse_fen(fen)
    assert rules.kings_facing(pos["board"])


def test_random_games(rounds=40):
    rng = random.Random(20260101)
    statuses = {}
    for _ in range(rounds):
        pos = rules.parse_fen(rules.START_FEN)
        hist = []
        no_capture = 0
        for ply in range(400):
            legal = rules.legal_moves(pos)
            if not legal:
                statuses["no_legal"] = statuses.get("no_legal", 0) + 1
                break
            mv = rng.choice(legal)
            board = pos["board"]
            cap = board[mv[2]][mv[3]]
            nb, _ = rules.apply_move(board, mv)
            hist.append(mv)
            no_capture = 0 if cap else no_capture + 1
            pos = {
                "board": nb,
                "side": rules.opp(pos["side"]),
                "halfmove": 0 if cap else pos.get("halfmove", 0) + 1,
                "fullmove": pos.get("fullmove", 1) + (1 if pos["side"] == rules.BLACK else 0),
            }
            # 每一步都要能 FEN 往返
            assert rules.to_fen(rules.parse_fen(rules.to_fen(pos))) == rules.to_fen(pos)
            if no_capture >= 120:
                statuses["draw60"] = statuses.get("draw60", 0) + 1
                break
        else:
            statuses["max_ply"] = statuses.get("max_ply", 0) + 1
    print("随机对局结束原因统计：", statuses)


def test_ai_moves():
    pos = rules.parse_fen(rules.START_FEN)
    for lv in (1, 2, 3):
        mv = ai_builtin.choose_move(pos, lv)
        assert mv in rules.legal_moves(pos), "AI 返回了非法走法"
        print("难度", lv, "AI 首选：", rules.move_to_uci(mv))


def test_mate_in_one():
    # 红车可以直接吃黑将？构造：黑将 e0，红车 e9 同一列，中间无子 → 不是必胜
    # 用简单杀法：双车错
    fen = "3k5/9/9/9/9/9/9/9/R8/3RK4 w - - 0 1"
    pos = rules.parse_fen(fen)
    mv = ai_builtin.choose_move(pos, 2)
    print("杀法测试 AI 走：", rules.move_to_uci(mv) if mv else None)


if __name__ == "__main__":
    test_start_position()
    test_blocked_moves()
    test_cannon_capture()
    test_check_detection()
    test_flying_general()
    test_ai_moves()
    test_mate_in_one()
    test_random_games()
    print("全部自检通过 ✔")
