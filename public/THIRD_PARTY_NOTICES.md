# 第三方素材与许可清单（THIRD_PARTY_NOTICES）

本文件逐项列出 Scan-Memories 发布包中分发或构建时依赖的第三方素材与工具。

本仓库的**代码**以 MIT 许可证发布（见 [LICENSE](https://github.com/ReSerendipity/Scan-Memories/blob/main/LICENSE)）。本清单内他人素材的许可证**不因本仓库的 MIT 条款而改变**，
各自仍按其原始许可证条款使用；若本清单与某素材的原始许可证冲突，以原始许可证为准。

## 1. 运行时依赖（随发布包分发）

| 名称 | 作者 / 来源 | 许可证 |
|---|---|---|
| Three.js | three.js authors · https://github.com/mrdoob/three.js | MIT（通过 npm `three@0.187.0` 引入，构建时打包进 `dist/assets/`） |

Three.js 的 MIT 许可证全文（按其要求随分发保留）：

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## 2. 构建 / 开发工具（不随发布包分发）

| 名称 | 作者 / 来源 | 许可证 | 说明 |
|---|---|---|---|
| Vite | Evan You 及贡献者 · https://vite.dev | MIT | 仅用于本地构建，产物中不含 Vite 运行时代码 |
| TypeScript | Microsoft · https://www.typescriptlang.org | Apache-2.0 | 仅用于类型检查（`tsc --noEmit`），不产出运行时代码 |
| Playwright | Microsoft · https://playwright.dev | Apache-2.0 | 仅用于本地浏览器验收测试，不随包分发 |

## 3. 字体

发布包不内嵌任何字体文件，仅通过 CSS `font-family` 引用系统字体
（Inter、Segoe UI、Microsoft YaHei、Songti SC、SimSun、Consolas）。
这些字体的许可由其各自所有者规定，在用户本机上按系统既有授权使用。

## 4. 内置场景几何

两套内置场景（暖灯 / 花影）的几何完全由本仓库代码程序化生成，不使用任何第三方模型、点云或扫描数据。
其形态参考第三方视频独立建模，背面与遮挡部分为**重建拟合**，并非原作者扫描数据。

## 5. 未随发布包分发的素材

| 素材 | 来源 | 处置 |
|---|---|---|
| 参考照片 `lamp-photo.jpg` / `botanical-photo.jpg` | 第三方抖音视频裁切 | **已从发布包移除**。原素材为第三方视频截图，公开再发布许可未确认，不随包分发 |
| 合成示意照片（原 `public/samples/synthetic-20261110/`） | 文生图（Trae GenerateImage），AI 合成并保留「AI 生成」水印 | **已移出发布目录**，仅保留在 `tests/fixtures/` 用于本地功能测试；其许可口径为 test-only |

## 6. 公有领域

本发布包未使用公有领域素材。

## 7. 用户自有素材

用户在应用内导入的照片、GLB / PLY 模型与导出的项目文件（`.scanmem.json`）由用户自行上传与持有，
仅在用户本机处理，不上传服务器，也不随本发布包分发。
