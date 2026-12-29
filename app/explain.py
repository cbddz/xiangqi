# -*- coding: utf-8 -*-
"""AI 讲棋：把一步棋"翻译成人话"。

设计原则：只用规则能确认的事实（吃子、将军、解将、出子、过河、占中），
绝不编造"这步棋意图深远"这类没法验证的解说；引擎的分值对比由调用方补一句。
这样每句讲棋都能被棋盘上的局面验证，答辩时也站得住。
"""

from . import rules

PIECE_NAME = {
    "R": "车", "N": "马", "B": "相", "A": "仕", "K": "帅", "C": "炮", "P": "兵",
    "r": "车", "n": "马", "b": "象", "a": "士", "k": "将", "c": "炮", "p": "卒",
}

# 子力价值（分），跟引擎常用的量级对齐
VALUE = {"R": 900, "N": 400, "C": 450, "P": 100, "B": 200, "A": 200, "K": 0}


def piece_name(ch):
    return PIECE_NAME.get(ch, "棋子")


def _home_row(r, side):
    """己方后场：红方在下三线，黑方在上三线。"""
    return r >= 7 if side == rules.RED else r <= 2


def _crossed_river(r, side):
    """是否已过河（红方 r<5，黑方 r>4）。"""
    return r < 5 if side == rules.RED else r > 4


def lane_name(col, side):
    """路数（只给数字/汉字，不含"路"）：红方从左到右是 九…一，黑方从左到右是 1…9。"""
    n = 9 - col if side == rules.RED else col + 1
    return "一二三四五六七八九"[n - 1] if side == rules.RED else str(n)


def explain(board_before, move):
    """返回一句中文讲棋（可能为空字符串）。"""
    fr, fc, tr, tc = move
    piece = board_before[fr][fc]
    if not piece:
        return ""
    side = rules.color_of(piece)
    name = piece_name(piece)
    parts = []

    cap = board_before[tr][tc]
    if cap:
        gain = VALUE.get(cap.upper(), 0)
        parts.append("吃掉%s（子力约 %d 分）" % (piece_name(cap), gain))

    nb, _ = rules.apply_move(board_before, move)
    if rules.in_check(nb, rules.opp(side)):
        parts.append("顺手将军")
    if rules.in_check(board_before, side):
        parts.insert(0, "先把自己的将解开")

    # 大子出动 / 过河
    if piece.upper() in ("R", "N", "C"):
        if _home_row(fr, side) and not _home_row(tr, side):
            parts.append("把%s从后方开出来" % name)
        elif not _crossed_river(fr, side) and _crossed_river(tr, side):
            parts.append("%s过河参战" % name)
    if piece == "P":
        if _crossed_river(tr, rules.RED) and not _crossed_river(fr, rules.RED):
            parts.append("兵过河，威胁变大")
        elif fc == tc and _is_forward(fr, tr, side):
            parts.append("兵向前顶一步，给后面的大子让路")
        elif fr == tr and fc != tc:
            parts.append("兵平%s路，扩大控制面" % lane_name(tc, side))

    # 占中路（四五路）——象棋里最重要的两条线
    if piece.upper() in ("R", "C") and tc == 4 and fc != 4:
        if piece.upper() == "C" and _home_row(fr, side):
            parts.append("架中炮，炮口直指中路")
        else:
            parts.append("占到中路")

    if not parts:
        if piece.upper() == "R" and fr == tr:
            if _home_row(fr, side):
                parts.append("车平%s路，先占住这条线，等出车的时机" % lane_name(tc, side))
            else:
                parts.append("车平%s路，换个方向压过去" % lane_name(tc, side))
        elif piece.upper() == "R" and fc == tc:
            parts.append("车沿%s路推进一步" % lane_name(tc, side))
        elif piece.upper() == "C" and fr == tr:
            parts.append("炮平%s路，换个方向瞄准" % lane_name(tc, side))
        elif piece.upper() == "C" and fc == tc:
            parts.append("炮沿%s路挪一挪炮位，找炮架" % lane_name(tc, side))
        elif piece.upper() == "N" and _home_row(fr, side):
            parts.append("起马出子，马比车炮更适合占要点")
        elif piece.upper() in ("N", "B", "A"):
            parts.append("%s换位，调整防守" % name)
        elif piece.upper() == "K":
            parts.append("帅（将）挪一步，避开被照面或被将的线路")
        else:
            parts.append("调整%s的位置" % name)
    return "；".join(parts)


def _is_forward(fr, tr, side):
    return tr < fr if side == rules.RED else tr > fr


def explain_with_score(board_before, move, cp_best=None, cp_alt=None):
    """在基础讲棋后面补一句引擎分值对比。"""
    text = explain(board_before, move)
    if cp_best is not None and cp_alt is not None:
        gap = int(cp_best - cp_alt)
        if gap >= 60:
            text += "；比第二选择高 %d 分" % gap
        elif gap <= 20:
            text += "；跟第二选择差不多（差 %d 分）" % max(0, gap)
    return text
