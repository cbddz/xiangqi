# -*- coding: utf-8 -*-
"""中文记谱回归测试：把常见的开局/残局走法逐条比对标准写法。"""
import sys
sys.path.insert(0, ".")

from app import notation, rules

pos = rules.parse_fen(rules.START_FEN)
board = pos["board"]

cases = [
    ((7, 7, 7, 4), "炮二平五"),      # 红炮 二路平到五路
    ((7, 1, 7, 4), "炮八平五"),
    ((9, 1, 7, 2), "马八进七"),      # 红马（八路）跳到七路
    ((9, 7, 7, 6), "马二进三"),
    ((9, 0, 8, 0), "车九进一"),
    ((6, 4, 5, 4), "兵五进一"),
    ((0, 0, 0, 1), "车1平2"),        # 黑方用阿拉伯数字、1 路在画面最左
    ((2, 7, 2, 4), "炮8平5"),
    ((0, 7, 2, 6), "马8进7"),
    ((9, 8, 9, 0), "车一平九"),
]

quick = {
    "start": cases,
}

ok = True
for move, expect in cases:
    got = notation.move_text(board, move)
    flag = "✔" if got == expect else "✘"
    if got != expect:
        ok = False
    print("%s %s -> %-10s 期望 %-10s %s" % (
        flag, move, got, expect, notation.move_plain(board, move)))

# 同列双车：前车/后车
two = [
    [None] * 9 for _ in range(10)
]
two[0][0] = "k"
two[9][4] = "K"
two[5][0] = "R"
two[7][0] = "R"
for mv, expect in [((5, 0, 5, 3), "前车平六"), ((7, 0, 7, 3), "后车平六"),
                   ((5, 0, 4, 0), "前车进一"), ((7, 0, 6, 0), "后车进一")]:
    got = notation.move_text(two, mv)
    flag = "✔" if got == expect else "✘"
    if got != expect:
        ok = False
    print("%s 双车 %s -> %-8s 期望 %-8s" % (flag, mv, got, expect))

# 帅的进退（红帅在九宫）
pal = [[None] * 9 for _ in range(10)]
pal[0][4] = "k"
pal[8][4] = "K"
for mv, expect in [((8, 4, 9, 4), "帅五退一"), ((8, 4, 8, 3), "帅五平六")]:
    got = notation.move_text(pal, mv)
    flag = "✔" if got == expect else "✘"
    if got != expect:
        ok = False
    print("%s 帅 %s -> %-8s 期望 %-8s" % (flag, mv, got, expect))
pal[9][4] = "K"
for mv, expect in [((8, 4, 9, 4), "前帅退一")]:
    got = notation.move_text(pal, mv)
    flag = "✔" if got == expect else "✘"
    if got != expect:
        ok = False
    print("%s 帅(两子同列) %s -> %-8s 期望 %-8s" % (flag, mv, got, expect))

print("全部通过 ✔" if ok else "有不符合的用例 ✘")
