# -*- coding: utf-8 -*-
"""中国象棋规则引擎：走法生成、将军判定、终局判定、FEN 读写。

棋盘坐标：(row, col)，row 0 在顶端（黑方底线），row 9 在底端（红方底线）。
FEN 采用标准象棋 FEN，大写=红方，小写=黑方，走子方 w=红 / b=黑。
UCI 坐标：文件 a-i 从左到右，横线 0-9 从红方底线往上，故 row = 9 - rank。
"""

START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"

RED, BLACK = "r", "b"

EMPTY_BOARD_ROWS = 10
EMPTY_BOARD_COLS = 9


def color_of(ch):
    return RED if ch.isupper() else BLACK


def opp(color):
    return BLACK if color == RED else RED


def inside(r, c):
    return 0 <= r < 10 and 0 <= c < 9


def in_palace(r, c, color):
    if not (3 <= c <= 5):
        return False
    return 7 <= r <= 9 if color == RED else 0 <= r <= 2


def in_own_half(r, color):
    return r >= 5 if color == RED else r <= 4


# ---------------------------------------------------------------- FEN
def parse_fen(fen):
    parts = fen.split()
    board = []
    for row in parts[0].split("/"):
        line = []
        for ch in row:
            if ch.isdigit():
                line.extend([None] * int(ch))
            else:
                line.append(ch)
        if len(line) != EMPTY_BOARD_COLS:
            raise ValueError("FEN 行宽错误: %s" % row)
        board.append(line)
    if len(board) != EMPTY_BOARD_ROWS:
        raise ValueError("FEN 行数错误")
    side = RED if parts[1] == "w" else BLACK
    nums = [p for p in parts[2:] if p.lstrip("-").isdigit()]
    halfmove = int(nums[0]) if len(nums) > 0 else 0
    fullmove = int(nums[1]) if len(nums) > 1 else 1
    return {"board": board, "side": side, "halfmove": halfmove, "fullmove": fullmove}


def to_fen(pos):
    rows = []
    for r in range(EMPTY_BOARD_ROWS):
        line, empty = "", 0
        for c in range(EMPTY_BOARD_COLS):
            ch = pos["board"][r][c]
            if ch is None:
                empty += 1
            else:
                if empty:
                    line += str(empty)
                    empty = 0
                line += ch
        if empty:
            line += str(empty)
        rows.append(line)
    return "%s %s - - %d %d" % (
        "/".join(rows),
        "w" if pos["side"] == RED else "b",
        pos.get("halfmove", 0),
        pos.get("fullmove", 1),
    )


# ---------------------------------------------------------------- UCI
def move_to_uci(move):
    fr, fc, tr, tc = move
    return "%s%d%s%d" % (chr(97 + fc), 9 - fr, chr(97 + tc), 9 - tr)


def uci_to_move(uci):
    return (9 - int(uci[1]), ord(uci[0]) - 97, 9 - int(uci[3]), ord(uci[2]) - 97)


# ---------------------------------------------------------------- 走法生成
def gen_pseudo(board, side):
    """生成伪合法走法（不检查是否送将）。"""
    for r in range(10):
        row = board[r]
        for c in range(9):
            ch = row[c]
            if not ch or color_of(ch) != side:
                continue
            kind = ch.upper()

            if kind == "K":
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nr, nc = r + dr, c + dc
                    if not in_palace(nr, nc, side):
                        continue
                    t = board[nr][nc]
                    if t is None or color_of(t) != side:
                        yield (r, c, nr, nc)

            elif kind == "A":
                for dr, dc in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
                    nr, nc = r + dr, c + dc
                    if not in_palace(nr, nc, side):
                        continue
                    t = board[nr][nc]
                    if t is None or color_of(t) != side:
                        yield (r, c, nr, nc)

            elif kind == "B":
                for dr, dc in ((2, 2), (2, -2), (-2, 2), (-2, -2)):
                    nr, nc = r + dr, c + dc
                    if not inside(nr, nc) or not in_own_half(nr, side):
                        continue
                    if board[r + dr // 2][c + dc // 2] is not None:   # 塞象眼
                        continue
                    t = board[nr][nc]
                    if t is None or color_of(t) != side:
                        yield (r, c, nr, nc)

            elif kind == "N":
                for dr, dc, lr, lc in (
                    (2, 1, 1, 0), (2, -1, 1, 0), (-2, 1, -1, 0), (-2, -1, -1, 0),
                    (1, 2, 0, 1), (-1, 2, 0, 1), (1, -2, 0, -1), (-1, -2, 0, -1),
                ):
                    nr, nc = r + dr, c + dc
                    if not inside(nr, nc):
                        continue
                    if board[r + lr][c + lc] is not None:              # 蹩马腿
                        continue
                    t = board[nr][nc]
                    if t is None or color_of(t) != side:
                        yield (r, c, nr, nc)

            elif kind == "R":
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nr, nc = r + dr, c + dc
                    while inside(nr, nc):
                        t = board[nr][nc]
                        if t is None:
                            yield (r, c, nr, nc)
                        else:
                            if color_of(t) != side:
                                yield (r, c, nr, nc)
                            break
                        nr, nc = nr + dr, nc + dc

            elif kind == "C":
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nr, nc = r + dr, c + dc
                    screen = False
                    while inside(nr, nc):
                        t = board[nr][nc]
                        if not screen:
                            if t is None:
                                yield (r, c, nr, nc)
                            else:
                                screen = True                              # 找到炮架
                        else:
                            if t is not None:
                                if color_of(t) != side:
                                    yield (r, c, nr, nc)
                                break
                        nr, nc = nr + dr, nc + dc

            elif kind == "P":
                fwd = -1 if side == RED else 1
                nr = r + fwd
                if inside(nr, c):
                    t = board[nr][c]
                    if t is None or color_of(t) != side:
                        yield (r, c, nr, c)
                crossed = (r <= 4) if side == RED else (r >= 5)
                if crossed:
                    for dc in (1, -1):
                        nc = c + dc
                        if not inside(r, nc):
                            continue
                        t = board[r][nc]
                        if t is None or color_of(t) != side:
                            yield (r, c, r, nc)


def apply_move(board, move):
    """返回 (新棋盘, 被吃棋子)。原棋盘不被修改。"""
    fr, fc, tr, tc = move
    nb = [row[:] for row in board]
    cap = nb[tr][tc]
    nb[tr][tc] = nb[fr][fc]
    nb[fr][fc] = None
    return nb, cap


def find_king(board, color):
    target = "K" if color == RED else "k"
    for r in range(10):
        row = board[r]
        for c in range(9):
            if row[c] == target:
                return (r, c)
    return None


def kings_facing(board):
    """将帅照面（同列且中间无子）。"""
    k1, k2 = find_king(board, RED), find_king(board, BLACK)
    if not k1 or not k2 or k1[1] != k2[1]:
        return False
    c = k1[1]
    r1, r2 = sorted((k1[0], k2[0]))
    for r in range(r1 + 1, r2):
        if board[r][c] is not None:
            return False
    return True


def square_attacked(board, sq, by_side):
    for mv in gen_pseudo(board, by_side):
        if mv[2] == sq[0] and mv[3] == sq[1]:
            return True
    return False


def in_check(board, color):
    """是否被将军（含将帅照面）。"""
    king = find_king(board, color)
    if king is None:
        return True
    if kings_facing(board):
        return True
    return square_attacked(board, king, opp(color))


def legal_moves(pos):
    """完整合法走法列表。"""
    board, side = pos["board"], pos["side"]
    result = []
    for mv in gen_pseudo(board, side):
        nb, _ = apply_move(board, mv)
        if find_king(nb, side) is None:      # 不可能发生，保险
            continue
        if in_check(nb, side):
            continue
        result.append(mv)
    return result


def is_legal(pos, move):
    return move in legal_moves(pos)


def move_map(pos):
    """{ "r,c": [[r,c], ...] } 供前端高亮。"""
    out = {}
    for fr, fc, tr, tc in legal_moves(pos):
        out.setdefault("%d,%d" % (fr, fc), []).append([tr, tc])
    return out


def legal_count_for_ai(pos):
    return len(legal_moves(pos))


# ---------------------------------------------------------------- 简易评估（供兜底 AI / 复盘使用）
PIECE_VALUE = {"K": 6000, "R": 900, "C": 450, "N": 400, "B": 200, "A": 200, "P": 100}


def _positional(kind, rr, c):
    """位置分：rr 为"以本方底线为 9"的镜像行号，c 为列。"""
    center = 4 - abs(c - 4)
    if kind == "P":
        if rr >= 5:                      # 未过河
            return 5 * (5 - rr) + center
        return 70 + 6 * (5 - rr) + center * 2   # 过河兵显著升值
    if kind == "N":
        return (9 - rr) * 5 + center * 6
    if kind == "C":
        return (9 - rr) * 3 + center * 4
    if kind == "R":
        return (9 - rr) * 2 + center * 3
    return 0


def static_eval(board, side):
    """红方视角分值（子力 + 位置），传入 side 后返回该方视角。"""
    score = 0
    for r in range(10):
        row = board[r]
        for c in range(9):
            ch = row[c]
            if not ch:
                continue
            kind = ch.upper()
            red = ch.isupper()
            rr = r if red else 9 - r
            v = PIECE_VALUE[kind] + _positional(kind, rr, c)
            score += v if red else -v
    return score if side == RED else -score


def material_balance(board):
    """红方 - 黑方的子力差（不含将帅）。"""
    diff = 0
    for r in range(10):
        for c in range(9):
            ch = board[r][c]
            if not ch or ch.upper() == "K":
                continue
            v = PIECE_VALUE[ch.upper()]
            diff += v if ch.isupper() else -v
    return diff


PIECE_NAME = {
    "K": "将帅", "A": "士仕", "B": "象相", "N": "马",
    "R": "车", "C": "炮", "P": "兵卒",
}
