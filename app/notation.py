# -*- coding: utf-8 -*-
"""中文记谱：把 (起 row/col) → (止 row/col) 翻译成「炮二平五」「马8进7」这种标准写法。

规则要点（按中国象棋通用记谱法）：
1. 红方用汉字数字（一~九），黑方用阿拉伯数字（1~9）。
2. 路数从「各自右手边」数起：
   - 红方在下，右手在画面右侧 → 红 n 路 = col (9-n)，即画面最右一列是「一路」；
   - 黑方在上，右手在画面左侧 → 黑 n 路 = col (n-1)，即画面最左一列是「1 路」。
3. 动作：
   - 同一横线移动 → 「平」+ 目标路数；
   - 朝对手方向 → 「进」，往回 → 「退」；
   - 车 / 炮 / 兵 / 帅(将) 的进、退后面写「走了几格」；
   - 马 / 相(象) / 仕(士) 的进、退后面写「到达哪一路」（因为它们走斜线，格数没意义）。
4. 同一纵线上有两颗以上同类棋子时，起始位置改用「前 / 后（中）」表示，避免写重。
"""

NAME_RED = {"K": "帅", "A": "仕", "B": "相", "N": "马", "R": "车", "C": "炮", "P": "兵"}
NAME_BLACK = {"K": "将", "A": "士", "B": "象", "N": "马", "R": "车", "C": "炮", "P": "卒"}

CN_NUM = "一二三四五六七八九十"
# 斜走的棋子：进/退 后面跟「目标路数」而不是「步数」
DIAGONAL = ("N", "B", "A")


def is_red(ch):
    return ch is not None and ch.isupper()


def piece_name(ch):
    table = NAME_RED if is_red(ch) else NAME_BLACK
    return table.get(ch.upper(), "子")


def file_no(col, red):
    """列号 → 该方视角的路数（1~9）。"""
    return (9 - col) if red else (col + 1)


def num_text(n, red):
    """数字写法：红方汉字，黑方阿拉伯。"""
    n = max(1, min(9, int(n)))
    return CN_NUM[n - 1] if red else str(n)


def _same_file_rows(board, fr, fc, ch):
    """同一列上、同一方、同一兵种的所有棋子行号（含自己）。"""
    want = ch.upper()
    rows = []
    for r in range(10):
        other = board[r][fc]
        if other and other.upper() == want and is_red(other) == is_red(ch):
            rows.append(r)
    return rows


def _front_first(rows, red):
    """按「由前到后」排序：红方行号小的是前，黑方行号大的是前。"""
    return sorted(rows) if red else sorted(rows, reverse=True)


def _position_prefix(board, fr, fc, ch):
    """起始位置写法：正常用路数，同列多子用 前/后/中。

    返回 (写法, 是否是相对位置)。相对位置要写在棋子名前（「前车进一」），
    路数写在棋子名后（「车二进一」），所以要把这个标记一起带出去。
    """
    red = is_red(ch)
    rows = _same_file_rows(board, fr, fc, ch)
    if len(rows) <= 1:
        return num_text(file_no(fc, red), red), False
    order = _front_first(rows, red)
    idx = order.index(fr)
    n = len(order)
    if n == 2:
        return ("前" if idx == 0 else "后"), True
    if n == 3:
        return ("前", "中", "后")[idx], True
    if idx == 0:
        return "前", True
    if idx == n - 1:
        return "后", True
    return num_text(idx + 1, red), True                   # 5 颗以上：前、二、三…、后


def move_text(board, move):
    """标准中文记谱，如「炮二平五」「马8进7」「前车进一」。"""
    fr, fc, tr, tc = move
    ch = board[fr][fc]
    if not ch:
        return "??"
    red = is_red(ch)
    name = piece_name(ch)
    token, relative = _position_prefix(board, fr, fc, ch)
    head = (token + name) if relative else (name + token)

    if tr == fr:
        return "%s平%s" % (head, num_text(file_no(tc, red), red))

    forward = (tr < fr) if red else (tr > fr)
    act = "进" if forward else "退"
    if ch.upper() in DIAGONAL:
        tail = num_text(file_no(tc, red), red)
    else:
        tail = num_text(abs(tr - fr), red)
    return "%s%s%s" % (head, act, tail)


def move_plain(board, move):
    """同一手的「人话版」，用于悬停提示：红炮：二路 → 五路（横走 2 格）。"""
    fr, fc, tr, tc = move
    ch = board[fr][fc]
    if not ch:
        return ""
    red = is_red(ch)
    who = ("红" if red else "黑") + piece_name(ch)
    a, b = file_no(fc, red), file_no(tc, red)
    if tr == fr:
        how = "横走"
        steps = abs(tc - fc)
        return "%s：%s路 → %s路（%s %d 格）" % (who, num_text(a, red), num_text(b, red), how, steps)
    forward = (tr < fr) if red else (tr > fr)
    how = "朝对方走" if forward else "往回走"
    return "%s：%s路 %s %d 格（还是 %s 路）" % (
        who, num_text(a, red), how, abs(tr - fr), num_text(a, red))


def describe(board, move):
    """(标准记谱, 人话版) —— 前端把后者放 title 里，鼠标悬停就能看懂。"""
    return move_text(board, move), move_plain(board, move)
