# -*- coding: utf-8 -*-
"""FastAPI 入口：静态页面 + 对弈 API + 复盘 API。"""

import math
import os

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import ai_builtin, coach, engine, explain, game, puzzles, rules, store

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "static")


def _version():
    path = os.path.join(BASE_DIR, "VERSION")
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return fh.read().strip() or "0.0.0"
    except OSError:
        return "0.0.0"


app = FastAPI(title="象棋 AI 助教", version=_version())


class NewReq(BaseModel):
    side: str = "r"          # r=玩家执红, b=玩家执黑
    level: int = 2           # 1-4


class MoveReq(BaseModel):
    game_id: str
    src: list[int]           # [row, col]
    dst: list[int]


class IdReq(BaseModel):
    game_id: str


class HintReq(BaseModel):
    game_id: str
    depth: int = 10          # 求助算得多深：6 快 / 10 标准 / 14 深


@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


@app.get("/puzzle")
def puzzle_page():
    # 0.8.0：残局闯关独立成一页（对弈页里不再塞题目列表）
    return FileResponse(os.path.join(STATIC_DIR, "puzzles.html"))


@app.get("/api/meta")
def meta():
    info = engine.status_info()
    return {
        "ai": "pikafish" if info["running"] else "builtin",
        "engine": info,
        "levels": [
            {"value": 1, "label": "入门（会漏棋，适合练手）"},
            {"value": 2, "label": "初级（偶尔失误）"},
            {"value": 3, "label": "中级（比较扎实）"},
            {"value": 4, "label": "高级（全力下，思考较久）"},
        ],
        "hint_levels": [
            {"value": 6, "label": "快（几乎秒回，看个大概）"},
            {"value": 10, "label": "标准（默认）"},
            {"value": 14, "label": "深（多等一两秒，更准）"},
        ],
        "version": app.version,
    }


@app.post("/api/new")
def api_new(req: NewReq):
    side = req.side if req.side in ("r", "b") else "r"
    level = min(4, max(1, int(req.level)))
    g = game.new_game(player_side=side, level=level)
    return g.state()


@app.post("/api/move")
def api_move(req: MoveReq):
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    if len(req.src) != 2 or len(req.dst) != 2:
        raise HTTPException(400, "坐标格式错误")
    move = (req.src[0], req.src[1], req.dst[0], req.dst[1])
    try:
        g.play(move)
    except ValueError as exc:
        raise HTTPException(400, str(exc))

    if g.status == "playing" and g.pos["side"] != g.player_side:
        g.ai_move()

    if g.puzzle:
        # 闯关：AI 已按最佳防守应将，这里让引擎复核杀势还在不在
        judge = _puzzle_judge(g)
        st = g.state()
        st.update(judge)
        return st

    if g.status != "playing":
        store.save(g.record())
    return g.state()


@app.post("/api/undo")
def api_undo(req: IdReq):
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    g.undo()
    return g.state()


@app.post("/api/resign")
def api_resign(req: IdReq):
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    g.resign()
    store.save(g.record())
    return g.state()


@app.post("/api/review")
def api_review(req: IdReq):
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    if not g.history:
        raise HTTPException(400, "还没有走过棋")
    return coach.review_game(g)


@app.post("/api/eval")
def api_eval(req: IdReq):
    """实时胜率：返回红方胜率、分值、引擎最优着。"""
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))

    if g.status == "red_win":
        return {"winrate": 100.0, "cp": 3000, "best_text": None,
                "source": "result", "advantage": "红方胜"}
    if g.status == "black_win":
        return {"winrate": 0.0, "cp": -3000, "best_text": None,
                "source": "result", "advantage": "黑方胜"}
    if g.status == "draw":
        return {"winrate": 50.0, "cp": 0, "best_text": None,
                "source": "result", "advantage": "和棋"}

    # 先把局面固定下来：引擎分析要一秒多，这期间如果对手/自己又走了一步，
    # g.pos 会变成新局面，拿它去翻译 best_uci 就会翻出「??」这种鬼东西。
    pos = g.pos
    fen = rules.to_fen(pos)
    info = engine.analyse_position(fen, depth=12)
    if info:
        cp = info["cp_red"]
        wdl = info["wdl_red"]
        source = "pikafish"
        best_uci = info["best_uci"]
    else:
        cp = rules.static_eval(g.pos["board"], rules.RED)
        wdl = None
        source = "static"
        best_uci = None

    # 有 WDL 就用引擎自己的胜平负概率，否则按分值拟合
    if wdl and sum(wdl) > 0:
        winrate = (wdl[0] + wdl[1] * 0.5) / 10.0      # 千分比 -> 百分比
    else:
        winrate = 50.0 * (1.0 + math.tanh(cp / 600.0))
    winrate = max(0.0, min(100.0, round(winrate, 1)))

    best_text = None
    best_why = None
    if best_uci:
        try:
            mv = rules.uci_to_move(best_uci)
            if mv in rules.legal_moves(pos):        # 只翻译当前局面里真能走的着
                best_text = coach.move_text(pos["board"], mv)
                best_why = explain.explain(pos["board"], mv)
        except Exception:
            best_text = None

    return {
        "winrate": winrate,
        "cp": max(-3000, min(3000, cp)),
        "best_text": best_text,
        "best_why": best_why,
        "source": source,
        "advantage": advantage_text(cp),
        # 胜/和/负三个概率（%），前端直接显示，解释「为什么不是 50/50」
        "wdl": ([round(wdl[0] / 10.0, 1), round(wdl[1] / 10.0, 1), round(wdl[2] / 10.0, 1)]
                if wdl and sum(wdl) > 0 else None),
    }


def advantage_text(cp):
    a = abs(cp)
    if a < 50:
        return "均势"
    if a < 150:
        side = "红方" if cp > 0 else "黑方"
        return side + "稍占优"
    if a < 350:
        side = "红方" if cp > 0 else "黑方"
        return side + "优势明显"
    if a < 800:
        side = "红方" if cp > 0 else "黑方"
        return side + "大优"
    return "红方胜势" if cp > 0 else "黑方胜势"


@app.post("/api/hint")
def api_hint(req: HintReq):
    """求助：返回最多 3 个「引擎真的算过」的候选走法，第 0 个是最推荐的。

    之前的实现只取引擎最优着 + 枚举到的前两个合法走法，后两个其实是随机着法，
    这也是"候选里出现奇怪走法"的原因。现在改成让引擎同时给 3 路候选（MultiPV）。
    求助强度只影响这里的搜索深度，跟对面 AI 的难度是两套独立设置。
    """
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    if g.status != "playing":
        raise HTTPException(400, "对局已结束")
    pos = g.pos
    legal = rules.legal_moves(pos)
    if not legal:
        return {"hints": []}

    depth = max(4, min(18, int(req.depth or 10)))
    ranked = engine.best_moves(pos, count=3, depth=depth)
    if not ranked:
        fallback = ai_builtin.choose_move(pos, 3)
        ranked = [(fallback, 0)] if fallback else []

    hints = []
    for i, (mv, cp) in enumerate(ranked):
        hints.append({
            "src": [mv[0], mv[1]],
            "dst": [mv[2], mv[3]],
            "text": coach.move_text(pos["board"], mv),
            "plain": coach.move_plain(pos["board"], mv),
            "rank": i,
            "cp": cp,
            # AI 讲棋：这步到底在干什么（吃子/将军/解将/出子/过河/占中）
            "why": explain.explain_with_score(
                pos["board"], mv,
                cp_best=ranked[0][1] if ranked else None,
                cp_alt=ranked[1][1] if len(ranked) > 1 else None,
            ),
        })
    return {"hints": hints, "best": 0, "depth": depth}


# ---------------------------------------------------------------- 残局闯关
SOLVED_PUZZLES = set()


class PuzzleReq(BaseModel):
    id: str


def _puzzle_judge(g):
    """闯关判题：不比对答案，一律让引擎复核"是否仍是杀势"。"""
    if g.status != "playing":
        if g.status == "red_win":           # 将死，或者困毙（象棋里同样算赢）
            SOLVED_PUZZLES.add(g.puzzle["id"])
            return {"puzzle_result": "win", "puzzle_msg": "通关！" + (g.reason or "将死")}
        g.reset_puzzle()
        return {"puzzle_result": "fail", "puzzle_msg": "没杀成，题目已重置，再试一次"}

    if len(g.history) > g.puzzle["mate"] * 2 + 2:
        g.reset_puzzle()
        return {"puzzle_result": "fail", "puzzle_msg": "步数已经超了，题目已重置"}

    info = engine.analyse_position(rules.to_fen(g.pos), depth=10)
    mate = (info or {}).get("mate")
    if mate is None or mate <= 0:
        g.reset_puzzle()
        return {"puzzle_result": "fail", "puzzle_msg": "这一步把杀势走丢了，题目已重置"}
    return {"puzzle_result": "playing",
            "puzzle_msg": "还在杀势上，继续（大约 %d 步内要将死）" % mate}


@app.get("/api/puzzle/list")
def api_puzzle_list():
    return {
        "puzzles": puzzles.public_list(),
        "solved": sorted(SOLVED_PUZZLES),
        "levels": [{"value": k, "label": v} for k, v in puzzles.LEVEL_NAME.items()],
    }


@app.post("/api/puzzle/start")
def api_puzzle_start(req: PuzzleReq):
    try:
        g = game.new_puzzle(req.id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    return g.state()


@app.post("/api/puzzle/hint")
def api_puzzle_hint(req: IdReq):
    try:
        g = game.get_game(req.game_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc))
    if not g.puzzle:
        raise HTTPException(400, "当前不是闯关模式")
    p = g.puzzle
    start = rules.parse_fen(p["fen"])
    mv = rules.uci_to_move(p["solution"])
    return {
        "tip": p["tip"],
        "move": coach.move_text(start["board"], mv),
        "plain": coach.move_plain(start["board"], mv),
        "src": [mv[0], mv[1]],
        "dst": [mv[2], mv[3]],
        "mate": p["mate"],
    }


@app.get("/api/games")
def api_games():
    return {"games": store.list_games()}


@app.get("/api/games/{gid}")
def api_game_detail(gid: str):
    try:
        return store.load(gid)
    except (KeyError, ValueError) as exc:
        raise HTTPException(404, str(exc))


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
