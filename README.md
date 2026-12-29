> **状态：暂时归档（Temporary Archive）｜2026-12-29**
>
> 本仓库处于 GitHub 只读归档状态。这是**暂时归档**，不是永久归档，也不代表项目终止。
> 归档期间，代码、提交历史以及已有的 Release / Pages 保持可访问；公开仓可克隆、Star、Fork，私有仓仅限现有协作者。不能提交代码、发起 Issue / PR、评论或发布新版本。
> 恢复开发时，由仓库所有者解除归档（unarchive），更新本声明，并同步修改治理台账中的 `lifecycle`。
> 治理口径见 [ReSerendipity/.github 治理规范 §15.7](https://github.com/ReSerendipity/.github/blob/main/governance/REPOSITORY_GUIDELINES.md)。
# Scan-Memories

三维扫描记忆浏览与演出工具（Vite + Three.js）。导入 GLB / PLY 场景与照片，按项目文件回放“扫描记忆”。

## 快速开始

```powershell
npm install
npm run dev      # http://127.0.0.1:5197
npm run build    # tsc --noEmit && vite build
npm test         # tsx --test tests/*.test.ts
npm run clean    # 将缓存/构建目录移入用户目录备份（会包含 node_modules）
npm run clean -- --dry-run
npm run test:clean
```

> `submit/` 是平台提交包的**暂存目录**（zip、`README-SUBMIT.md`、随包配置），按 `.gitignore` 不入库，可由 `npm run build` 重新打包。
也可以把 `.glb` / `.ply` 直接拖到中间画布导入（单文件上限 128 MiB）；拖入其它格式会明确拒绝，不会静默忽略。文件头或结构损坏时，会显示稳定错误码并保留当前场景，可在提示中重新选择文件。

浏览器回归需先启动开发服务器，再在另一个终端运行：

```powershell
npm run dev
node tests/browser.mjs
```

可用 `SCAN_MEMORIES_URL` 指定测试地址、用 `SCAN_MEMORIES_OUTPUT` 指定仓库内输出目录；默认写入 `output/validation/`。

## 文档

- 文件格式与导入容错：[docs/PROJECT_FORMAT.md](docs/PROJECT_FORMAT.md)
- 架构与模块边界：[ARCHITECTURE.md](ARCHITECTURE.md)
- 素材制作规范：[docs/ASSET_SPEC.md](docs/ASSET_SPEC.md)
- 许可证：[LICENSE](LICENSE)（代码 MIT）· [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md)（[public 分发副本](public/THIRD_PARTY_NOTICES.md)）
- 文档索引：[docs/INDEX.md](docs/INDEX.md)
- 本地参考资料（`output/reference-analysis/`）不入库，仅本机保留

## 目录

- `src/`：应用源码（场景导入、项目读写、渲染）
- `tests/`：单元测试与 Playwright 用例（含 `fixtures/` 合成测试素材）
- `public/`：随构建分发的静态文件（许可清单等）
