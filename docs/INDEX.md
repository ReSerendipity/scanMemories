# 文档索引（Scan-Memories）

> 最后核对日期：2026-12-29
> 本文件为仓内文档入口索引，列出所有 tracked 文档路径、用途、状态。

## 现行文档

| 路径 | 用途 | 状态 |
|---|---|---|
| [`README.md`](../README.md) | 仓总入口：快速开始、命令、配置与环境变量 | 现行 |
| [`ARCHITECTURE.md`](../ARCHITECTURE.md) | 真实模块边界、数据流、外部依赖与变更影响面 | 现行 |
| [`ASSET_SPEC.md`](ASSET_SPEC.md) | 素材制作规范 v1（交付包结构、坐标单位、几何格式硬限制） | 现行 |
| [`PROJECT_FORMAT.md`](PROJECT_FORMAT.md) | GLB/PLY/照片/项目文件契约、错误码与损坏文件降级行为 | 现行 |
| [`LICENSE`](../LICENSE) | 代码许可证（MIT） | 现行 |
| [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) | 第三方素材与工具许可清单（仓内维护副本） | 现行 |
| [`public/THIRD_PARTY_NOTICES.md`](../public/THIRD_PARTY_NOTICES.md) | 随构建分发的许可副本；与仓内清单同步维护 | 现行 |
| [`start-local.cmd`](../start-local.cmd) | 本地一键启动脚本（默认端口 5197） | 现行 |

## 本地文档（不入库，已随本地目录清理丢失）

| 路径 | 用途 | 状态 |
|---|---|---|
| `output/reference-analysis/01-video-analysis.md` | 双视频内容分析（S1 阶段参考取证） | 本地已清理，无备份 |
| `output/reference-analysis/02-reuse-analysis.md` | 可复用实现检索与轮子判定（S2–S4） | 本地已清理，无备份 |
| `output/reference-analysis/03-development-spec.md` | 开发需求规格基线 v0.1 | 本地已清理，无备份 |
| `output/reference-analysis/04-fidelity-review.md` | 实现后视觉对照与复刻度评分 | 本地已清理，无备份 |

## 归档文档

| 路径 | 用途 | 状态 |
|---|---|---|
| [`_archive/README.internal.reconstructed.md`](../_archive/README.internal.reconstructed.md) | 原 `local/README.internal.md` 的重建版（非原文，仅作维护背景留存） | 历史 |
| [`_archive/INDEX.md`](../_archive/INDEX.md) | 归档区索引与本地丢失说明 | 历史 |

## 状态口径

- **现行**：当前实现依据，可直接引用
- **本地**：仅本机保留，不入库（`output/` 被 `.gitignore` 忽略）
- **历史**：保留链条上游，不作为实现依据
- **废弃**：已被取代，仅留档