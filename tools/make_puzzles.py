# -*- coding: utf-8 -*-
"""残局闯关题库生成器（离线跑一次，结果落成 app/puzzles.py）。

思路：不做"凭空编题"——随机撒少量棋子（残局型），交给 Pikafish 验证，
只保留引擎确认「红方 N 步内强制将死」的局面，并把引擎给的破解着法一起写进题库。
这样每道题都是引擎背书的，答辩时老师随机点也不会翻车。

用法：python tools/make_puzzles.py [--rounds 400]
"""
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import engine, rules  # noqa: E402

RED_KING = (9, 4)
PIECE_CHARS = {
    "R": "车", "N": "马", "C": "炮", "P": "兵",
    "r": "车", "n": "马", "c": "炮", "p": "卒",
}
COMBO_NAME = {
    ("R", "N"): "车马杀", ("R", "C"): "车炮杀", ("R", "R"): "双车杀",
    ("N", "C"): "马炮杀", ("R", "P"): "车兵杀", ("C", "C"): "双炮杀",
    ("R", "N", "C"): "车马炮杀", ("R", "C", "C"): "车双炮杀",
}


def empty_board():
    return [[None] * 9 for _ in range(10)]


def face_to_face(board):
    """将帅照面（同一列且中间无子）——这种局面不合法，直接丢掉。"""
    k = [None, None]
    for r in range(10):
        for c in range(9):
            ch = board[r][c]
            if ch == "K":
                k[0] = (r, c)
            elif ch == "k":
                k[1] = (r, c)
    if not k[0] or not k[1]:
        return True
    if k[0][1] != k[1][1]:
        return False
    c = k[0][1]
    lo, hi = sorted([k[0][0], k[1][0]])
    for r in range(lo + 1, hi):
        if board[r][c]:
            return False
    return True


def build(combo, bking, spots, defenders=0):
    board = empty_board()
    board[RED_KING[0]][RED_KING[1]] = "K"
    board[bking[0]][bking[1]] = "k"
    for ch, (r, c) in zip(combo, spots):
        board[r][c] = ch
    # 黑方加一点守子（士/象）：纯光杆将的局面大半是"困毙"，那不是我们想教的杀法
    free_palace = [(r, c) for r in range(0, 3) for c in (3, 4, 5)
                   if board[r][c] is None]
    free_ele = [(r, c) for r, c in ((0, 2), (0, 6), (2, 0), (2, 4), (2, 8))
                if board[r][c] is None]
    guards = []
    for i in range(defenders):
        pool = free_palace if i % 2 == 0 else free_ele
        if not pool:
            break
        sq = random.choice(pool)
        pool.remove(sq)
        if sq in free_palace:
            free_palace.remove(sq) if sq in free_palace else None
        guards.append(sq)
        board[sq[0]][sq[1]] = "a" if sq in [(r, c) for r in range(3) for c in (3, 4, 5)] else "b"
    if face_to_face(board):
        return None
    pos = {"board": board, "side": rules.RED, "halfmove": 0, "fullmove": 1}
    if rules.in_check(board, rules.BLACK):
        return None                     # 起手就被将军，不成题
    if not rules.legal_moves(pos):
        return None
    return pos


def pv_is_checkmate(pos, max_plies=6, depth=12):
    """按引擎最佳着法走几手，判断最后是不是「将死」（而不是困毙）。"""
    for _ in range(max_plies):
        legal = rules.legal_moves(pos)
        if not legal:
            checking = rules.in_check(pos["board"], pos["side"])
            return checking
        info = safe_analyse(rules.to_fen(pos), depth=depth)
        if not info:
            return False
        mv = rules.uci_to_move(info[0]["uci"])
        if mv not in legal:
            return False
        nb, _ = rules.apply_move(pos["board"], mv)
        pos = {"board": nb, "side": rules.opp(pos["side"]),
               "halfmove": 0, "fullmove": pos["fullmove"] + 1}
    return False


def random_spot(taken):
    while True:
        r = random.randint(0, 7)
        c = random.randint(0, 8)
        if (r, c) not in taken and (r, c) != RED_KING:
            taken.add((r, c))
            return r, c


def safe_analyse(fen, depth=12, tries=2):
    """引擎偶尔会卡死（httpx 队列超时），这里重启一次再试。"""
    for _ in range(tries):
        try:
            eng = engine.get()
            if eng is None:
                return None
            return eng.analyse(fen, depth=depth)
        except Exception as exc:          # noqa: BLE001
            print("  引擎异常，重启：", exc)
            try:
                engine._INSTANCE.quit()
            except Exception:
                pass
            engine._INSTANCE = None
            engine._TRIED = False
    return None


def main():
    rounds = 400
    seed = 20261229
    if "--rounds" in sys.argv:
        rounds = int(sys.argv[sys.argv.index("--rounds") + 1])
    if "--seed" in sys.argv:
        seed = int(sys.argv[sys.argv.index("--seed") + 1])
    random.seed(seed)                # 可复现：同一颗种子出同一套题库

    combos = [("R", "N"), ("R", "C"), ("R", "R"), ("N", "C"), ("R", "P"),
              ("R", "N", "C"), ("R", "C", "C"), ("C", "C")]
    found = []
    for i in range(rounds):
        combo = random.choice(combos)
        bking = (random.randint(0, 2), 4)
        taken = {bking}
        spots = [random_spot(taken) for _ in combo]
        pos = build(combo, bking, spots, defenders=random.choice((0, 1, 1, 2)))
        if not pos:
            continue
        fen = rules.to_fen(pos)
        info = safe_analyse(fen, depth=12)
        if not info:
            continue
        item = info[0]
        mate = item.get("mate")
        if not mate or mate < 1 or mate > 3:
            continue
        # 关键：整条杀路走到底必须是「将死」，困毙的题不要
        if not pv_is_checkmate(pos, max_plies=item["mate"] * 2 + 1, depth=12):
            continue
        key = (combo, mate)
        if sum(1 for f in found if (f["combo"], f["mate"]) == key) >= 2:
            continue
        found.append({
            "combo": combo, "mate": mate, "fen": fen, "uci": item["uci"],
            "board": pos["board"],
        })
        print(f"[{i}] {combo} mate={mate} {fen} {item['uci']}")
        if len(found) >= 12:
            break

    print(f"\n共 {len(found)} 道题（引擎验证通过）")
    for f in found:
        print(f["combo"], f["mate"], f["fen"], f["uci"])

    # 增量存档：引擎偶尔会崩，分批跑时把每次命中都追加到候选池，避免重跑
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "puzzle_candidates.json")
    pool = []
    if os.path.isfile(out):
        try:
            with open(out, encoding="utf-8") as fh:
                pool = json.load(fh)
        except Exception:
            pool = []
    seen = {p["fen"] for p in pool}
    for f in found:
        if f["fen"] not in seen:
            pool.append({"fen": f["fen"], "uci": f["uci"], "mate": f["mate"]})
            seen.add(f["fen"])
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(pool, fh, ensure_ascii=False, indent=1)
    print("候选池累计 %d 道 -> %s" % (len(pool), out))


if __name__ == "__main__":
    main()

