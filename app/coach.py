# -*- coding: utf-8 -*-
"""AI 助教：逐步评分、失误分级、点评文案。

设计原则：引擎/评估函数负责"算"，本模块只负责"翻译成人话"。
后续接入大模型时，把 narrate() 换成调用 LLM 即可，输入的事实结构不变。
"""

from . import ai_builtin, engine, notation, rules

# 损失阈值（cp）：0-40 好棋 / 40-100 可行 / 100-250 疑问手 / 250+ 失误
TAGS = (
    (40, "好棋", "good"),
    (100, "可行", "ok"),
    (250, "疑问手", "doubt"),
    (10 ** 9, "失误", "blunder"),
)

PIECE_LABEL = {
    "K": "老将", "A": "士", "B": "象", "N": "马",
    "R": "车", "C": "炮", "P": "兵",
}


def tag_of(loss):
    for limit, name, css in TAGS:
        if loss < limit:
            return name, css
    return "失误", "blunder"


def evaluate_fen(fen):
    """局面评估（红方视角）。有引擎用引擎，没有就用静态评估。"""
    info = engine.analyse_position(fen, depth=10)
    if info is not None:
        return info["cp_red"], "engine"
    pos = rules.parse_fen(fen)
    return rules.static_eval(pos["board"], rules.RED), "static"


def move_text(board, move):
    """标准中文记谱（炮二平五 / 马8进7），刻意不用 a0-b8 那种坐标。"""
    return notation.move_text(board, move)


def move_plain(board, move):
    """人话版说明，给棋谱/复盘条目做悬停提示用。"""
    return notation.move_plain(board, move)


def narrate(step, board_before, loss, tag, recommend=None):
    """把一个失误翻译成教练语气的一段话（模板版，可替换为 LLM）。"""
    side = "红方" if step["side"] == "r" else "黑方"
    cap = step.get("capture")
    head = "第 %d 回合%s走 %s。" % (step["turn"], side, step["text"])

    if tag == "好棋":
        return head + "这步接近引擎首选，保持这个判断。"
    if tag == "可行":
        return head + "方向没问题，评价值波动 %d 分，属于正常范围。" % loss

    if cap is not None and rules.PIECE_VALUE[cap.upper()] >= 400:
        reason = "把%s送给了对手" % PIECE_LABEL[cap.upper()]
    elif loss >= 250:
        reason = "局面评分直接掉了 %d 分" % loss
    else:
        reason = "比最佳选择差了 %d 分" % loss

    tail = ""
    if recommend:
        tail = "引擎更看好 %s。" % recommend
    else:
        tail = "建议落子前先检查：对手有没有吃子、将军、抽将的手段。"
    return head + reason + "。" + tail


def review_game(game, top_n=3):
    """复盘整盘棋，返回逐步分析与整体统计。"""
    steps = []
    evals = []
    prev_fen = rules.to_fen(rules.parse_fen(rules.START_FEN))

    for item in game.history:
        fen_after = item["fen_after"]
        v_before, src = evaluate_fen(prev_fen)
        v_after, _ = evaluate_fen(fen_after)
        # 统一换算成"行棋方视角"：分值下降即为损失
        if item["side"] == rules.RED:
            loss = v_before - v_after
        else:
            loss = v_after - v_before
        loss = max(0, min(loss, 3000))
        tag, css = tag_of(loss)
        board_before = item["board_before"]
        step = {
            "ply": item["ply"],
            "turn": item["turn"],
            "side": item["side"],
            "text": move_text(board_before, item["move"]),
            "plain": move_plain(board_before, item["move"]),
            "uci": item["uci"],
            "loss": loss,
            "tag": tag,
            "css": css,
            "fen_before": prev_fen,
            "fen_after": fen_after,
            "capture": item["capture"],
            "source": src,
        }
        steps.append(step)
        evals.append(step)
        prev_fen = fen_after

    # 给最严重的几个失误补一条"推荐走法"
    worst = sorted(steps, key=lambda s: -s["loss"])[:top_n]
    worst_plies = {s["ply"] for s in worst}
    for step in steps:
        recommend = None
        if step["ply"] in worst_plies and step["loss"] >= 100:
            pos = rules.parse_fen(step["fen_before"])
            best = engine.best_move(pos, level=4) or ai_builtin.choose_move(pos, 3)
            if best:
                recommend = move_text(pos["board"], best)
        step["comment"] = narrate(step, None, int(step["loss"]), step["tag"], recommend)

    good = sum(1 for s in steps if s["css"] == "good")
    ok = sum(1 for s in steps if s["css"] == "ok")
    doubt = sum(1 for s in steps if s["css"] == "doubt")
    blunder = sum(1 for s in steps if s["css"] == "blunder")
    total = len(steps) or 1
    accuracy = round((good + ok * 0.6) / total * 100)

    return {
        "steps": steps,
        "summary": {
            "total": len(steps),
            "good": good,
            "ok": ok,
            "doubt": doubt,
            "blunder": blunder,
            "accuracy": accuracy,
            "avg_loss": round(sum(s["loss"] for s in steps) / total),
            "worst": [{"ply": s["ply"], "text": s["text"], "loss": s["loss"]} for s in worst],
            "evaluator": evals[0]["source"] if evals else "static",
        },
    }
