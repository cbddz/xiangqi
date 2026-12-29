---
title: Xiangqi AI Coach
emoji: ♟️
colorFrom: indigo
colorTo: gray
sdk: docker
app_port: 8000
pinned: false
license: gpl-3.0
short_description: 中国象棋人机对弈 + AI 讲棋 + 残局闯关
---

# 象棋 · AI 对弈与助教

一个可以随时打开的在线中国象棋：**人机对弈 + 实时胜率 + 中文棋谱 + 逐步回看 + 失误复盘 + AI 讲棋 + 残局闯关**。
前端是 three.js 真 3D 棋盘（固定正俯视、拿子倾斜、运子抛物线），后端是 FastAPI。

- 对弈：`/`
- 残局闯关：`/puzzle`
- 接口自检：`/api/meta`

## 关于棋力（免费档说明）

这个 Space 用免费 CPU 基础档，镜像里**没有** Pikafish 的 Linux 二进制，
所以走的是项目内置的简易 Alpha-Beta AI：规则完整、功能齐全，但棋力明显弱于皮卡鱼。

想恢复满血棋力：把 Linux 版 `pikafish` 与 `pikafish.nnue` 放进本仓库的 `engine/` 再重新部署，
或在 Space 的 Settings → Variables 里加 `PIKAFISH_PATH` 指向你放的绝对路径。

## 冷启动

免费 Space 闲置一段时间会休眠，第一次打开等 20~60 秒属正常，之后就是热的。
