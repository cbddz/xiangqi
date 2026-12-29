# -*- coding: utf-8 -*-
"""把生成式音频（人声 / 木质音效）整理成站点可直接用的 wav。

用法：python tools/prep_audio.py
输入：.tmpaudio/*.wav（text_to_audio_plus 生成后下载的原始文件）
输出：static/audio/*.wav（单声道 44.1k / 16bit，首尾静音裁掉，加 5ms 淡入淡出）

说明：
- 人声（voice_*）峰值归一到 0.90，音效（木质）归一到 0.62，保证喊话比撞击音突出。
- 裁剪阈值 -48 dBFS：TTS 前后常带 100~300ms 静音，留着会让动画和声音对不上。
"""
import array
import os
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, ".tmpaudio")
DST = os.path.join(ROOT, "static", "audio")

# 源文件 -> (目标文件名, 峰值目标)
PLAN = {
    "pickup2.wav": ("pickup.wav", 0.62),
    "drop2.wav": ("drop.wav", 0.62),
    "capture2.wav": ("capture.wav", 0.70),
    "voice_eat.wav": ("voice_eat.wav", 0.90),
    "voice_check.wav": ("voice_check.wav", 0.90),
    "voice_dead.wav": ("voice_dead.wav", 0.90),
    "voice_draw.wav": ("voice_draw.wav", 0.90),
}

THRESH = 10 ** (-48 / 20.0)  # 相对满幅的线性阈值


def load_mono(path):
    with wave.open(path, "rb") as w:
        ch, sw, sr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    if sw != 2:
        raise SystemExit(f"{path}: 只支持 16bit，实际 {sw*8}bit")
    a = array.array("h")
    a.frombytes(raw)
    if ch == 2:
        mono = array.array("h", [0]) * (len(a) // 2)
        for i in range(len(mono)):
            mono[i] = int((a[2 * i] + a[2 * i + 1]) / 2)
        a = mono
    return a, sr


def trim(a, sr):
    peak = max(1, max(abs(x) for x in a))
    th = THRESH * peak
    i, j = 0, len(a) - 1
    while i < len(a) and abs(a[i]) < th:
        i += 1
    while j > i and abs(a[j]) < th:
        j -= 1
    pad = int(0.006 * sr)  # 前后各留 6ms，避免裁掉起音
    i = max(0, i - pad)
    j = min(len(a) - 1, j + pad)
    return a[i:j + 1]


def norm(a, target):
    peak = max(1, max(abs(x) for x in a))
    g = (target * 32767) / peak
    out = array.array("h", [0]) * len(a)
    for i, x in enumerate(a):
        v = int(x * g)
        out[i] = 32767 if v > 32767 else (-32768 if v < -32768 else v)
    return out


def fade(a, sr):
    n = max(1, int(0.005 * sr))
    for i in range(min(n, len(a))):
        a[i] = int(a[i] * (i / n))
    for i in range(min(n, len(a))):
        a[len(a) - 1 - i] = int(a[len(a) - 1 - i] * (i / n))
    return a


def save(path, a, sr):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(a.tobytes())


def main():
    os.makedirs(DST, exist_ok=True)
    for src, (dst, target) in PLAN.items():
        p = os.path.join(SRC, src)
        if not os.path.exists(p):
            print(f"跳过（缺文件）: {src}")
            continue
        a, sr = load_mono(p)
        a = trim(a, sr)
        a = norm(a, target)
        a = fade(a, sr)
        out = os.path.join(DST, dst)
        save(out, a, sr)
        print(f"{src:16s} -> {dst:16s} {len(a)/sr:5.2f}s  {os.path.getsize(out)/1024:6.1f} KB")


if __name__ == "__main__":
    main()
