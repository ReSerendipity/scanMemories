# Scan-Memories 内部维护说明（重建版）

> 归档日：2026-12-29 ｜ 原路径：`local/README.internal.md` ｜ 性质：原文件从未入库且本地目录已删除，本文件依据归档时仓库内容重建，**不是原文**，仅作历史与维护背景留存。

## 1. 项目定位与状态

- Vite + Three.js（`three 0.187.0`）+ TypeScript 7 的单页工具，用于浏览、组织与演出三维扫描记忆。
- 公开仓库，已于 2026-12-29 归档（只读）；默认分支 `main`。
- 入口：`src/main.ts`；场景/几何：`model-geometry.ts`、`models.ts`、`presets.ts`、`renderer.ts`、`types.ts`；样式：`style.css`。
- 文档真值源：根 `README.md`（操作手册）、`docs/ASSET_SPEC.md`、`docs/PROJECT_FORMAT.md`、`docs/THIRD_PARTY_NOTICES.md`、`docs/INDEX.md`。
- 归档前提交的 Release `v0.1.0` 含 `Scan-Memories-submit.zip` 与 `scan-memories-review-2026-11-28.md`，作为提交包与审查记录留存。

## 2. 本地开发与校验

```powershell
npm install          # 或 npm ci（有 package-lock.json 时）
npm run dev          # http://127.0.0.1:5197，strictPort
npm run build        # tsc --noEmit && vite build
npm test             # tsx --test tests/*.test.ts（tsx 直接执行）
```

浏览器回归（需先跑 `npm run dev`，默认探测 `http://127.0.0.1:5197`，可用 `SCAN_MEMORIES_URL` 覆盖）：

```powershell
node tests/browser.mjs
```

清理（把缓存/构建产物移到用户目录备份，包含 `node_modules`；先 dry-run 再真删）：

```powershell
npm run clean -- --dry-run
npm run clean
npm run test:clean   # 清理脚本单测
```

## 3. 行为红线与已知边界

- `src/` 导入面板接受 `.glb` / `.ply` 单文件，上限 128 MiB；其他格式应提示拖入 `.glb` / `.ply`，不要放开任意格式。
- 损坏或不支持的文件必须给稳定错误码并**保留当前场景**，不能把已有扫描删掉或卡死。
- 修改渲染基元/模型渲染模型后，同时更新 `docs/ASSET_SPEC.md`；修改 `project.json` 字段时更新 `docs/PROJECT_FORMAT.md`。
- 新增或更新打包依赖（如 three、Playwright）时，同步 `public/THIRD_PARTY_NOTICES.md`、`docs/THIRD_PARTY_NOTICES.md` 与 `src/style.css` 顶部注释。
- `submit/` 为平台暂存目录，默认不入库；`npm run build` 会在 `submit/` 存在时自动重打包。
- `output/` 与本机 `output/reference-analysis/` 不入库；其中参考素材核对材料未随仓库保留，本地目录已删除，无法从远端恢复。
- `.githooks/pre-push` 与 `scripts/clean-build-artifacts.mjs` 配合防止构建产物误入库。

## 4. 归档前验证（远程快照口径）

- `npm ci` 通过（约 16s，31 个包）；`npm run build` 通过（4 个文件，约 755.1 KB）；`npm test` 24/24 通过；`output/`、`submit/`、`node_modules/` 未入库。
- 归档后仅作只读查阅；需要继续开发时先由所有者解除归档并更新治理台账。