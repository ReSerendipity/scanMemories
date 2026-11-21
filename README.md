# Scan-Memories

三维扫描记忆浏览与演出工具（Vite + Three.js）。导入 GLB / PLY 场景与照片，按项目文件回放“扫描记忆”。

## 快速开始

```powershell
npm install
npm run dev      # http://127.0.0.1:5197
npm run build    # tsc --noEmit && vite build
npm test         # tsx --test tests/*.test.ts
```

也可以把 `.glb` / `.ply` 直接拖到中间画布导入（单文件上限 128 MiB）；拖入其它格式会明确拒绝，不会静默忽略。

## 文档

- 素材制作规范：[ASSET_SPEC.md](ASSET_SPEC.md)
- 许可证：[LICENSE](LICENSE)（代码 MIT）· [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- 文档索引：[docs/INDEX.md](docs/INDEX.md)
- 本地参考资料（`output/reference-analysis/`）不入库，仅本机保留

## 目录

- `src/`：应用源码（场景导入、项目读写、渲染）
- `tests/`：单元测试与 Playwright 用例（含 `fixtures/` 合成测试素材）
- `public/`：随构建分发的静态文件（许可清单等）
