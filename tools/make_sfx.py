# -*- coding: utf-8 -*-
"""合成棋子音效（不依赖任何音频素材/外部库，纯 math + wave）。

输出到 static/audio/：
  pickup.wav  拿棋（短促、轻）
  slide.wav   运子（极轻的气流声）
  drop.wav    落棋（木/塑料棋子磕在木棋盘上的"嗒"）
  capture.wav 吃子（更脆、更响的一下，带一点余响）
  check.wav   将军（木鱼/钟片质感的两声）
  end.wav     终局（低沉的"咚"）

原理：把"撞击声"拆成两部分——极短的噪声脉冲（撞击瞬间的空气爆音）
+ 若干带指数衰减的谐振正弦（棋子本体和木板的共振），叠起来就像硬物互撞。
"""

import math
import os
import random
import struct
import wave

SR = 22050
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "audio")


def _render(dur, modes, noise=0.0, noise_tau=0.004, thump=None, seed=1, gain=1.0, wash=0.0):
    """modes: [(频率Hz, 衰减时间常数s, 幅度)]，thump: (频率, 衰减, 幅度)。"""
    n = int(SR * dur)
    rnd = random.Random(seed)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        s = 0.0
        for f, tau, amp in modes:
            s += amp * math.exp(-t / tau) * math.sin(2 * math.pi * f * t)
        if thump:
            f, tau, amp = thump
            s += amp * math.exp(-t / tau) * math.sin(2 * math.pi * f * t)
        if noise:
            s += noise * math.exp(-t / noise_tau) * rnd.uniform(-1, 1)
        if wash:      # 轻微"木头摩擦"的底噪，让声音不那么干
            s += wash * math.exp(-t / (dur * 0.5)) * rnd.uniform(-1, 1) * 0.3
        out[i] = s

    # 归一化 + 轻微软限幅，避免削顶爆音
    peak = max(1e-6, max(abs(x) for x in out))
    out = [math.tanh((x / peak) * 1.1) * gain for x in out]
    # 首尾 3ms 淡入淡出，去掉咔哒
    fade = int(SR * 0.003)
    for i in range(min(fade, n)):
        out[i] *= i / fade
        out[n - 1 - i] *= i / fade
    return out


def _write(name, samples):
    path = os.path.join(OUT_DIR, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = b"".join(struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32000)) for s in samples)
        w.writeframes(frames)
    return path, len(samples) / SR


def _mix(a, b, offset_sec):
    off = int(offset_sec * SR)
    n = max(len(a), len(b) + off)
    out = [0.0] * n
    for i, x in enumerate(a):
        out[i] += x
    for i, x in enumerate(b):
        out[i + off] += x
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    made = []

    # 拿棋：轻轻捏起的一下，音高偏低、余响很短
    pickup = _render(0.13, [(520, 0.020, 0.5), (1170, 0.012, 0.28)], noise=0.30, noise_tau=0.003, gain=0.55)
    made.append(("pickup.wav", pickup))

    # 运子：几乎听不见的气流，只在慢动作里能感到"在动"
    slide = _render(0.20, [(300, 0.09, 0.10)], noise=0.05, noise_tau=0.06, wash=0.9, gain=0.22)
    made.append(("slide.wav", slide))

    # 落棋：木板 + 硬棋子的"嗒"
    drop = _render(
        0.26,
        [(430, 0.030, 0.62), (980, 0.018, 0.42), (2150, 0.009, 0.22)],
        noise=0.85, noise_tau=0.0035,
        thump=(152, 0.045, 0.38), gain=0.95,
    )
    made.append(("drop.wav", drop))

    # 吃子：更脆更响，第二下（棋子被拿走的磕碰）
    cap = _render(
        0.34,
        [(510, 0.040, 0.72), (1240, 0.024, 0.50), (2620, 0.012, 0.30)],
        noise=1.0, noise_tau=0.003,
        thump=(168, 0.060, 0.45), seed=5, gain=1.0,
    )
    cap2 = _render(0.16, [(760, 0.022, 0.35), (1700, 0.012, 0.22)], noise=0.55, noise_tau=0.003, seed=9, gain=0.55)
    made.append(("capture.wav", _mix(cap, cap2, 0.055)))

    # 将军：木鱼/钟片，两声、有明显音高，一听就知道"出事了"
    g1 = _render(0.55, [(660, 0.10, 0.55), (1320, 0.055, 0.30), (1980, 0.028, 0.18)], noise=0.18, noise_tau=0.004, gain=0.85)
    g2 = _render(0.45, [(880, 0.085, 0.40), (1760, 0.045, 0.22)], noise=0.14, noise_tau=0.004, seed=3, gain=0.6)
    made.append(("check.wav", _mix(g1, g2, 0.13)))

    # 终局：低沉的"咚"
    end = _render(
        0.85,
        [(190, 0.22, 0.55), (380, 0.10, 0.25), (760, 0.05, 0.12)],
        noise=0.35, noise_tau=0.006,
        thump=(96, 0.18, 0.5), gain=0.9,
    )
    made.append(("end.wav", end))

    for name, samples in made:
        path, dur = _write(name, samples)
        print("%-12s %5.2fs  %6d bytes" % (name, dur, os.path.getsize(path)))


if __name__ == "__main__":
    main()
