# -*- coding: utf-8 -*-
"""AI 讲棋自检：跑几十个常见开局/中局着法，确认每句都说得通、不出现空话。

用法：python tools/test_explain.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import coach, explain, rules  # noqa: E402


def run(cases):
    pos = rules.parse_fen(rules.START_FEN)
    ok = 0
    for board, mv in cases:
        text = explain.explain(board, mv)
        name = coach.move_text(board, mv)
        flag = "OK  " if text and "None" not in text else "FAIL"
        if flag == "OK  ":
            ok += 1
        print("%s %-8s %s" % (flag, name, text))
    print("\n%d/%d 通过" % (ok, len(cases)))
    return ok == len(cases)


def main():
    cases = []
    boards = []

    # 1) 开局常见着法：中炮、起马、出车、挺兵、飞相、上士
    start = rules.parse_fen(rules.START_FEN)["board"]
    for mv in [(7, 7, 7, 4), (9, 7, 8, 7), (9, 8, 9, 7), (9, 1, 7, 2),
               (6, 2, 5, 2), (9, 6, 7, 4), (9, 3, 8, 4), (7, 1, 7, 4)]:
        if mv in rules.legal_moves(rules.parse_fen(rules.START_FEN)):
            cases.append((start, mv))

    # 2) 中局：吃子、过河、将军、解将
    mid = rules.parse_fen("r1bakab1r/9/1cn4c1/p1p1p1p1p/9/2P6/P3P1P1P/1CN2C3/9/R1BAKAB1R w - - 0 1")["board"]
    midpos = {"board": mid, "side": rules.RED, "halfmove": 0, "fullmove": 1}
    for mv in rules.legal_moves(midpos):
        fr, fc, tr, tc = mv
        if mid[tr][tc]:                      # 找一步吃子
            cases.append((mid, mv))
            break
    for mv in rules.legal_moves(midpos):
        fr, fc, tr, tc = mv
        if not mid[tr][tc] and mid[fr][fc].upper() == "R" and rules.color_of(mid[fr][fc]) == rules.RED:
            cases.append((mid, mv))          # 车的一步（看是否"过河/占中"）
            break

    # 3) 被将军必须解将的局面
    check = rules.parse_fen("4k4/9/9/9/9/9/9/4r4/9/4K4 w - - 0 1")
    for mv in rules.legal_moves(check)[:2]:
        cases.append((check["board"], mv))

    if not cases:
        print("没有可用用例")
        return 1
    return 0 if run(cases) else 1


if __name__ == "__main__":
    sys.exit(main())
