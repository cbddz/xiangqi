# -*- coding: utf-8 -*-
"""开局识别回归测试：跑几条常见着法，确认开局名对得上。"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import game, opening  # noqa: E402
from app import rules  # noqa: E402

CASES = [
    ("空对局不硬猜", [], None),
    ("炮二平五", [(7, 7, 7, 4)], "中炮"),
    ("炮八平五", [(7, 1, 7, 4)], "中炮"),
    ("兵七进一", [(6, 2, 5, 2)], "仙人指路"),
    ("相三进五", [(9, 2, 7, 4)], "飞相局"),
    ("马二进三", [(9, 7, 7, 6)], "起马局"),
    ("炮二平六", [(7, 7, 7, 3)], "过宫炮"),
    ("中炮对顺手炮", [(7, 7, 7, 4), (2, 7, 2, 4)], "中炮对顺手炮"),
    ("中炮对列手炮", [(7, 7, 7, 4), (2, 1, 2, 4)], "中炮对列手炮"),
    ("中炮对屏风马",
     [(7, 7, 7, 4), (0, 7, 2, 6), (9, 7, 7, 6), (0, 1, 2, 2)], "中炮对屏风马"),
    ("中炮对反宫马",
     [(7, 7, 7, 4), (0, 1, 2, 2), (9, 7, 7, 6), (2, 7, 2, 5)], "中炮对反宫马"),
    ("仙人指路对卒底炮", [(6, 2, 5, 2), (2, 1, 2, 2)], "仙人指路对卒底炮"),
]


def run():
    bad = 0
    for label, moves, want in CASES:
        got = opening.classify(moves)
        got_name = got["name"] if got else None
        ok = got_name == want
        print(("  OK  " if ok else "  FAIL") + f" {label}: {got_name}")
        if not ok:
            bad += 1

    # 走真局面复核一次：确认这些着法在真实规则下确实合法（防止坐标写错）
    g = game.Game(player_side="r", level=2)
    seq = [(7, 7, 7, 4), (0, 7, 2, 6), (9, 7, 7, 6), (0, 1, 2, 2)]
    for mv in seq:
        legal = rules.legal_moves(g.pos)
        if mv not in legal:
            print(f"  FAIL 着法 {mv} 在真实局面里不合法")
            bad += 1
            break
        g.play(mv)
    st = g.state()
    got = st["opening"]["name"] if st["opening"] else None
    print(f"  真实对局复核: {got}")
    if got != "中炮对屏风马":
        bad += 1

    print("\n全部通过" if bad == 0 else f"\n有 {bad} 条不通过")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(run())
