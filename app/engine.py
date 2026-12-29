# -*- coding: utf-8 -*-
"""Pikafish 引擎桥接（UCI 协议）。

未放置引擎文件时 available() 返回 False，站点自动退回内置 AI。
放置方式：把 pikafish.exe 与 pikafish.nnue 放到项目根目录的 engine/ 下，
或用环境变量 PIKAFISH_PATH 指定 exe 路径。
"""

import os
import queue
import random
import subprocess
import threading

from . import rules

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE_DIR = os.path.join(BASE_DIR, "engine")

# 难度分级。注意：Pikafish 不支持 Stockfish 的 "Skill Level" 选项（会回 "No such option"），
# 所以棋力只能靠「搜索深度 + 多路候选（MultiPV）+ 按分差随机取一档」来分。
#   depth   : 搜索深度，越浅越容易看不出后续
#   multipv : 让引擎同时给几个候选着（从好到坏排序）
#   window  : 允许在「最优分往下 window 分」范围内的候选里随机选一个（越大越容易下差棋）
#   blunder : 直接"走一步明显亏的"的概率（初学体验要能赢）
LEVEL_POLICY = {
    1: {"depth": 1, "multipv": 8, "window": 260, "blunder": 0.30},
    2: {"depth": 2, "multipv": 6, "window": 130, "blunder": 0.12},
    3: {"depth": 6, "multipv": 3, "window": 45, "blunder": 0.02},
    4: {"depth": 14, "multipv": 1, "window": 0, "blunder": 0.0},
}
LEVEL_NAMES = {1: "入门", 2: "初级", 3: "中级", 4: "高级"}


def _locate():
    exe = os.environ.get("PIKAFISH_PATH")
    nnue = os.path.join(ENGINE_DIR, "pikafish.nnue")
    if exe and os.path.isfile(exe):
        return exe, nnue
    for name in ("pikafish.exe", "pikafish"):
        p = os.path.join(ENGINE_DIR, name)
        if os.path.isfile(p):
            return p, nnue
    return None, None


class Pikafish:
    def __init__(self, exe, nnue_path):
        self.exe = exe
        self.nnue = nnue_path
        self.q = queue.Queue()
        self.lock = threading.Lock()
        self.p = subprocess.Popen(
            [exe], cwd=os.path.dirname(exe) or ".",
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, bufsize=1,
        )
        threading.Thread(target=self._reader, daemon=True).start()
        self._send("uci")
        self._wait("uciok")
        if nnue_path and os.path.isfile(nnue_path):
            self._send("setoption name EvalFile value %s" % nnue_path.replace("\\", "/"))
        self._send("setoption name Threads value 4")
        self._send("setoption name Hash value 256")
        # 默认 false：不打开的话引擎 info 行里根本没有 wdl，胜率只能退回 tanh(cp) 拟合值
        self._send("setoption name UCI_ShowWDL value true")
        self._send("isready")
        self._wait("readyok")

    def _reader(self):
        for line in self.p.stdout:
            self.q.put(line.strip())

    def _send(self, cmd):
        self.p.stdin.write(cmd + "\n")
        self.p.stdin.flush()

    def _wait(self, prefix, timeout=30):
        while True:
            line = self.q.get(timeout=timeout)
            if line.startswith(prefix):
                return line

    def _drain(self):
        while not self.q.empty():
            try:
                self.q.get_nowait()
            except queue.Empty:
                break

    def set_multipv(self, n):
        with self.lock:
            self._send("setoption name MultiPV value %d" % max(1, int(n)))

    def analyse(self, fen, depth, multipv=1):
        """多路分析。返回 [{uci, cp_red, wdl_red}]，按引擎强弱排序，第 0 个最优。"""
        with self.lock:
            self._drain()
            self._send("setoption name MultiPV value %d" % max(1, int(multipv)))
            self._send("position fen %s" % fen)
            self._send("go depth %d" % depth)
            red_turn = fen.split()[1] == "w"
            lines = {}
            best = None
            while True:
                line = self.q.get(timeout=120)
                if line.startswith("info"):
                    if " pv " not in line:
                        continue
                    idx = 1
                    if " multipv " in line:
                        try:
                            idx = int(line.split(" multipv ")[1].split()[0])
                        except (ValueError, IndexError):
                            idx = 1
                    uci = line.split(" pv ")[1].split()[0]
                    cp, mate, wdl = None, None, None
                    if " wdl " in line:
                        try:
                            wdl = [int(x) for x in line.split(" wdl ")[1].split()[:3]]
                        except (ValueError, IndexError):
                            wdl = None
                    if " score mate " in line:
                        try:
                            mate = int(line.split(" score mate ")[1].split()[0])
                        except (ValueError, IndexError):
                            mate = None
                    elif " score cp " in line:
                        try:
                            cp = int(line.split(" score cp ")[1].split()[0])
                        except (ValueError, IndexError):
                            cp = None
                    if cp is None and mate is None and not wdl:
                        continue
                    if mate is not None:
                        cp = (30000 - abs(mate) * 100) * (1 if mate > 0 else -1)
                    wdl_red = None
                    if wdl:
                        wdl_red = wdl if red_turn else [wdl[2], wdl[1], wdl[0]]
                    lines[idx] = {
                        "uci": uci,
                        "cp_red": (cp or 0) if red_turn else -(cp or 0),
                        "wdl_red": wdl_red,
                        # mate：正数=当前走子方 N 步杀（步数按"着"算，杀棋距离），负数=被杀
                        "mate": mate,
                    }
                elif line.startswith("bestmove"):
                    best = line.split()[1]
                    break

            out = [lines[k] for k in sorted(lines)]
            if not out and best and best != "(none)":
                out = [{"uci": best, "cp_red": 0, "wdl_red": None}]
            return out

    def quit(self):
        try:
            self._send("quit")
            self.p.wait(timeout=5)
        except Exception:
            try:
                self.p.kill()
            except Exception:
                pass


_INSTANCE = None
_TRIED = False


def get():
    """懒加载单例；不可用返回 None。"""
    global _INSTANCE, _TRIED
    if _INSTANCE is not None:
        return _INSTANCE
    if _TRIED:
        return None
    _TRIED = True
    exe, nnue = _locate()
    if not exe:
        return None
    try:
        _INSTANCE = Pikafish(exe, nnue)
    except Exception as exc:            # 引擎文件损坏/位数不匹配等
        print("[engine] 启动失败，退回内置 AI：", exc)
        _INSTANCE = None
    return _INSTANCE


def available():
    return get() is not None


def _choose(cand, policy):
    """按难度策略从候选里挑一个：低难度会在低分候选里随机，甚至故意走一步亏棋。"""
    best_cp = cand[0][1]
    if policy["blunder"] and random.random() < policy["blunder"]:
        weak = [mv for (mv, cp) in cand if cp <= best_cp - 150]
        return random.choice(weak) if weak else cand[-1][0]
    pool = [mv for (mv, cp) in cand if cp >= best_cp - policy["window"]]
    return random.choice(pool) if pool else cand[0][0]


def best_move(pos, level=2):
    eng = get()
    if not eng:
        return None
    policy = LEVEL_POLICY.get(level, LEVEL_POLICY[2])
    legal_uci = {rules.move_to_uci(m): m for m in rules.legal_moves(pos)}
    try:
        lines = eng.analyse(rules.to_fen(pos), policy["depth"], policy["multipv"])
    except Exception as exc:
        print("[engine] 查询失败：", exc)
        return None
    cand = [(ln["uci"], ln["cp_red"]) for ln in lines if ln["uci"] in legal_uci]
    if not cand:
        return None
    return legal_uci.get(_choose(cand, policy))


def best_moves(pos, count=3, depth=10):
    """助教/求助用：返回 count 个真实候选 [(move, cp_red)]，第 0 个最优。"""
    eng = get()
    if not eng:
        return []
    legal_uci = {rules.move_to_uci(m): m for m in rules.legal_moves(pos)}
    try:
        lines = eng.analyse(rules.to_fen(pos), depth, count)
    except Exception as exc:
        print("[engine] 分析失败：", exc)
        return []
    out = [(legal_uci[ln["uci"]], ln["cp_red"]) for ln in lines if ln["uci"] in legal_uci]
    return out[:count]


def analyse_position(fen, depth=12):
    """完整分析：返回 dict(best_uci, cp_red, wdl_red)，失败返回 None。"""
    eng = get()
    if not eng:
        return None
    try:
        lines = eng.analyse(fen, depth, 1)
        if not lines:
            return None
        top = lines[0]
        return {"best_uci": top["uci"], "cp_red": top["cp_red"],
                "wdl_red": top["wdl_red"], "mate": top.get("mate")}
    except Exception as exc:
        print("[engine] 分析失败：", exc)
        return None


def status_info():
    exe, nnue = _locate()
    if exe:
        get()                       # 触发一次启动，失败会自动退回内置 AI
    return {
        "engine_found": bool(exe),
        "engine_path": exe,
        "nnue_found": bool(nnue and os.path.isfile(nnue)),
        "running": _INSTANCE is not None,
    }
