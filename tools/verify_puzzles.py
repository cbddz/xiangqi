# -*- coding: utf-8 -*-
"""题库体检：把每道题按引擎最佳着法走到底，确认最后真的是「将死」。

为什么需要这一步：象棋里"困毙"（对方无子可动）也算赢，但它和"将死"是两回事，
闯关题要教的是"把将将死"，所以困毙的题要剔掉。
用法：python tools/verify_puzzles.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import engine, puzzles, rules  # noqa: E402


def play_pv(fen, max_plies=8, depth=12):
    """按引擎最佳着法走，返回 (着法列表, 终局是否将死, 是否困毙)。"""
    pos = rules.parse_fen(fen)
    seq = []
    for _ in range(max_plies):
        legal = rules.legal_moves(pos)
        if not legal:
            checking = rules.in_check(pos["board"], pos["side"])
            return seq, checking, not checking
        info = engine.get().analyse(rules.to_fen(pos), depth=depth)
        if not info:
            return seq, False, False
        mv = rules.uci_to_move(info[0]["uci"])
        if mv not in legal:
            return seq, False, False
        seq.append(mv)
        nb, _ = rules.apply_move(pos["board"], mv)
        pos = {"board": nb, "side": rules.opp(pos["side"]),
               "halfmove": 0, "fullmove": pos["fullmove"] + 1}
    return seq, False, False


def main():
    keep, drop = [], []
    for p in puzzles.PUZZLES:
        seq, mate, stale = play_pv(p["fen"], max_plies=6)
        ok = mate and len(seq) <= p["mate"] * 2
        tag = "OK  " if ok else ("困毙" if stale else "FAIL")
        print(f"{tag} {p['id']} {p['name']:16s} mate={p['mate']} 实际 {len(seq)} 手 -> {'将死' if mate else ('困毙' if stale else '未杀')}")
        (keep if ok else drop).append(p)

    print(f"\n可用 {len(keep)} 道，剔除 {len(drop)} 道")
    for p in drop:
        print("  剔除:", p["id"], p["name"])
    return keep


if __name__ == "__main__":
    main()
