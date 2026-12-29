# -*- coding: utf-8 -*-
"""题库编译：把手挑的候选局面过一遍引擎，输出 app/puzzles.py 的内容。

为什么不用随机撒点：纯光杆将的局面大量是「困毙」（对方无子可动，规则上也赢），
但闯关要教的是「把将将死」，所以这里的门槛是——
用引擎最佳着法走到底，最后一步必须是被将军且无路可走（将死），否则丢弃。

用法：python tools/build_puzzles.py > app/puzzles.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import engine, rules  # noqa: E402

# 手挑的候选：名字和提示先写好人话，能不能入库交给引擎裁决
CANDIDATES = [
    # 一步杀
    {"fen": "8R/9/4k4/3N5/9/9/9/4C4/9/4K4 w - - 0 1", "level": 1,
     "name": "车马炮一步杀", "tip": "马控退路，炮守中路，车沉底一将就是死。"},
    {"fen": "9/9/4k4/9/4N4/9/9/5C3/9/4K4 w - - 0 1", "level": 1,
     "name": "马炮一步杀", "tip": "马跳到将门口，炮在后面一线，注意「闷宫」。"},
    {"fen": "4k4/N3a4/6R2/9/9/9/9/9/9/4K4 w - - 0 1", "level": 1,
     "name": "车马一步杀", "tip": "黑方有士守中，先看谁能封住将的退路。"},
    # 两步杀
    {"fen": "4ka3/4N2R1/9/9/9/9/9/9/9/4K4 w - - 0 1", "level": 2,
     "name": "车马连将成杀", "tip": "马先占住要点，车再连将收网。"},
    {"fen": "9/4k4/9/4C4/2R6/9/6C2/9/9/4K4 w - - 0 1", "level": 2,
     "name": "车双炮两步杀", "tip": "双炮同线是重炮，车负责封路。"},
    {"fen": "4k4/9/9/5R3/9/6C2/9/4C4/9/4K4 w - - 0 1", "level": 2,
     "name": "车双炮两步杀（二）", "tip": "重炮中路，车从侧翼配合。"},
    # 组合杀
    {"fen": "9/9/b3ka3/9/3R5/9/4N4/9/9/4K4 w - - 0 1", "level": 3,
     "name": "车马破象入宫", "tip": "黑有象守角，先把车压到中路再上马。"},
]


def pv(fen, max_plies=8, depth=12):
    pos = rules.parse_fen(fen)
    seq = []
    for _ in range(max_plies):
        legal = rules.legal_moves(pos)
        if not legal:
            return seq, rules.in_check(pos["board"], pos["side"])
        info = engine.get().analyse(rules.to_fen(pos), depth=depth)
        if not info:
            return seq, False
        mv = rules.uci_to_move(info[0]["uci"])
        if mv not in legal:
            return seq, False
        seq.append(mv)
        nb, _ = rules.apply_move(pos["board"], mv)
        pos = {"board": nb, "side": rules.opp(pos["side"]),
               "halfmove": 0, "fullmove": pos["fullmove"] + 1}
    return seq, False


def main():
    rows = []
    for c in CANDIDATES:
        seq, mate_ok = pv(c["fen"])
        if not mate_ok:
            print("# 丢弃（不是将死）：%s %s" % (c["name"], c["fen"]), file=sys.stderr)
            continue
        red_moves = (len(seq) + 1) // 2
        if red_moves > 3:
            print("# 丢弃（太长 %d 步）：%s" % (red_moves, c["name"]), file=sys.stderr)
            continue
        c = dict(c, mate=red_moves, level=min(3, red_moves),
                 solution=rules.move_to_uci(seq[0]))
        rows.append(c)
        print("# ok %s -> %d 步杀 首着 %s" % (c["name"], red_moves, c["solution"]), file=sys.stderr)

    print('# -*- coding: utf-8 -*-')
    print('"""残局闯关题库（每道都经 Pikafish 走完全部杀路验证：最后一步是将死）。')
    print('')
    print('由 tools/build_puzzles.py 生成，不要手改 FEN；要加题请改那个脚本再重跑。')
    print('- mate   : 红方需要几步将死（1 = 一步杀）')
    print('- solution: 引擎给出的首着（只用于「提示」，判题靠引擎实时复核）')
    print('"""')
    print('')
    print('PUZZLES = [')
    for i, c in enumerate(rows, 1):
        print('    {')
        print('        "id": "p%02d", "level": %d, "mate": %d, "name": "%s",'
              % (i, c["level"], c["mate"], c["name"]))
        print('        "fen": "%s",' % c["fen"])
        print('        "solution": "%s",' % c["solution"])
        print('        "tip": "%s",' % c["tip"])
        print('    },')
    print(']')
    print('')
    print('BY_ID = {p["id"]: p for p in PUZZLES}')
    print('')
    print('LEVEL_NAME = {1: "入门（一步杀）", 2: "进阶（两步杀）", 3: "挑战（组合杀）"}')
    print('')
    print('')
    print('def public_list():')
    print('    """给前端的题面（不含解法）。"""')
    print('    return [{')
    print('        "id": p["id"], "name": p["name"], "level": p["level"],')
    print('        "level_name": LEVEL_NAME[p["level"]], "mate": p["mate"],')
    print('    } for p in PUZZLES]')
    print('')
    print('')
    print('def get(pid):')
    print('    p = BY_ID.get(pid)')
    print('    if p is None:')
    print('        raise KeyError("没有这道题")')
    print('    return p')


if __name__ == "__main__":
    main()
