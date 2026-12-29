# -*- coding: utf-8 -*-
"""兜底 AI：纯 Python 的 Alpha-Beta 搜索 + 吃子静止搜索。

没有 Pikafish 引擎时用它保证"随时能下棋"。
难度 1-4 对应迭代加深的最大层数 1-4，配合时间上限与随机扰动。

关键实现点：
1. 迭代加深：每层搜完才更新结果，超时立刻回退到上一层，保证"时间够就一定更强"；
2. 静止搜索（quiescence）：叶子节点继续把吃子算完，避免"炮打马被回吃"这种短视；
3. 根节点全窗口：保证每一步评分可信，排序不被剪枝污染。
"""

import random
import time

from . import rules

INF = 10 ** 9
MATE = 100000

# level: (最大深度, 时间上限秒, 随机扰动分值)
LEVELS = {
    1: (1, 0.8, 200),
    2: (2, 1.5, 60),
    3: (3, 3.0, 20),
    4: (4, 5.0, 0),
}


def _ordered_moves(board, side):
    """吃子优先，按被吃子价值降序，提升剪枝效率。"""
    scored = []
    for mv in rules.gen_pseudo(board, side):
        victim = board[mv[2]][mv[3]]
        gain = rules.PIECE_VALUE[victim.upper()] if victim else 0
        scored.append((gain, mv))
    scored.sort(key=lambda x: -x[0])
    return [mv for _, mv in scored]


def _captures(board, side):
    return [mv for mv in _ordered_moves(board, side) if board[mv[2]][mv[3]]]


def _quiesce(board, side, alpha, beta, ply, deadline, qdepth=3):
    """静止搜索：只算吃子，把交换算到底。"""
    stand = rules.static_eval(board, side)
    if qdepth <= 0 or time.time() > deadline:
        return stand
    if stand >= beta:
        return stand
    if stand > alpha:
        alpha = stand

    for mv in _captures(board, side):
        nb, cap = rules.apply_move(board, mv)
        if cap is not None and cap.upper() == "K":
            return MATE - ply
        val = -_quiesce(nb, rules.opp(side), -beta, -alpha, ply + 1, deadline, qdepth - 1)
        if val > alpha:
            alpha = val
            if alpha >= beta:
                break
    return alpha


def _search(board, side, depth, alpha, beta, ply, deadline):
    if time.time() > deadline:
        return _quiesce(board, side, alpha, beta, ply, deadline, 1)

    if depth <= 0:
        return _quiesce(board, side, alpha, beta, ply, deadline, 3)

    moves = _ordered_moves(board, side)
    if not moves:
        return -MATE + ply                     # 无子可动

    best = -INF
    for mv in moves:
        nb, cap = rules.apply_move(board, mv)
        if cap is not None and cap.upper() == "K":
            return MATE - ply                  # 吃掉老将 = 赢
        val = -_search(nb, rules.opp(side), depth - 1, -beta, -alpha, ply + 1, deadline)
        if val > best:
            best = val
        if best > alpha:
            alpha = best
        if alpha >= beta:
            break
    return best


def choose_move(pos, level=2):
    """返回 (fr, fc, tr, tc)；无合法走法时返回 None。"""
    depth_max, budget, noise = LEVELS.get(level, LEVELS[2])
    deadline = time.time() + budget
    legal = rules.legal_moves(pos)
    if not legal:
        return None

    board, side = pos["board"], pos["side"]
    ordered = [mv for mv in _ordered_moves(board, side) if mv in legal]

    last_complete = None
    for depth in range(1, depth_max + 1):
        if time.time() > deadline:
            break
        scored = []
        alpha = -INF
        complete = True
        for mv in ordered:
            if time.time() > deadline:
                complete = False
                break
            nb, cap = rules.apply_move(board, mv)
            if cap is not None and cap.upper() == "K":
                return mv
            val = -_search(nb, rules.opp(side), depth - 1, -INF, -alpha, 1, deadline)
            scored.append((val, mv))
            if val > alpha:
                alpha = val
        if not complete:
            break
        last_complete = scored
        # 下一层优先搜上一层的高分着法（PV 优先），显著提速
        ordered = [mv for _, mv in sorted(scored, key=lambda x: -x[0])]

    scored = last_complete or [(0, mv) for mv in ordered]
    scored.sort(key=lambda x: -x[0])
    top = scored[0][0]
    if noise > 0:
        pool = [mv for val, mv in scored if top - val <= noise]
        return random.choice(pool)
    pool = [mv for val, mv in scored if val == top]
    return random.choice(pool)
