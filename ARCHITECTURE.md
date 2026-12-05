# 架构 — Scan-Memories

> 本文依据 2026-12-05 的 `src/`、测试与构建配置整理。实现变更涉及时，应同步更新组件边界、数据流与验证入口。

## 1. 定位

Scan-Memories 是本地运行的三维扫描记忆浏览与演出工具：导入 GLB / PLY 或照片，在时间轴上呈现粒子显形、扩散、回归与记忆卡片，并可将项目保存为 `.scanmem.json`。应用无账号、无服务端上传；内置灯与植物场景由代码程序化生成，不是原始扫描数据。

## 2. 组件与依赖方向

| 组件 | 实际文件 | 职责 |
|---|---|---|
| 页面入口 | `index.html` | 控制面板、舞台、记忆卡片、说明对话框；加载 `src/main.ts` |
| 应用控制器 | `src/main.ts` | 绑定 UI 与拖放事件，维护当前项目、播放状态、导入令牌和场景切换，调度渲染与项目读写 |
| 项目预设 | `src/presets.ts` | 灯 / 植物场景的默认文案、时长与参数 |
| 类型与参数边界 | `src/types.ts` | `ProjectRecord`、`ParticleData`、场景 / 运动枚举与数值范围 |
| 内置模型 | `src/models.ts`、`src/model-geometry.ts` | 构造暖灯 / 花影的 CPU 表面、颜色、区域与采样点；不依赖 GPU 生成几何 |
| 导入与项目持久化 | `src/project-io.ts` | GLB / PLY / 图片解析、归一化与校验，项目 JSON 序列化 / 反序列化，照片读取及单图浮雕 |
| 三维渲染 | `src/renderer.ts` | Three.js 场景、OrbitControls、后期处理、粒子着色器、时间轴姿态与截图 |
| 视觉样式 | `src/style.css` | 控制面板、舞台、响应式布局与减少动态效果适配 |
| 构建适配 | `vite.config.ts` | 相对资源路径、IIFE 输出；构建后移除 `module` / `crossorigin`，使 `dist/index.html` 可经 `file://` 打开 |

依赖方向为：`main.ts` 调用预设、导入 / 项目读写与渲染；`models.ts` 依赖 `model-geometry.ts`；上述模块共同依赖 `types.ts`。`renderer.ts` 只接收 `ParticleData` 与 `ProjectRecord`，不负责文件解析或项目持久化。

## 3. 数据流

1. 启动时 `main.ts` 从 `createPreset()` 取得项目，调用 `buildLamp()` / `buildBotanical()` 或使用已导入的自定义点数据。
2. `ParticleData`（位置、颜色、区域、随机种子）和 `ProjectRecord` 进入 `ParticleStage.setData()`；参数变化经 `updateSettings()` 同步到着色器 uniform 与背景。
3. 播放、拖动时间轴或镜头操作驱动 `stage.render(time)`；照片与文案由 DOM 记忆层同步显示。
4. 导入 GLB / PLY 时，`project-io.ts` 在本机解析、限制大小与点数、拒绝外部资源，再将网格 / 点云转换为 `ParticleData`；单图生成的是启发式亮度浮雕，不是真实深度重建。
5. 保存项目时，`serializeProject()` 校验并编码项目；自定义场景可包含压缩编码后的点数据。读取时 `parseProject()` 执行字段、范围、编码和图片文件头校验，失败由 UI 显示错误并保留当前场景。

## 4. 外部依赖

| 依赖 | 用途 | 不可用或受限行为 |
|---|---|---|
| 现代浏览器、WebGL | Three.js 渲染、图片解码与本地文件操作 | 无 WebGL / JS 时无法进入三维演出 |
| `three`（运行时依赖） | 场景、控制器、后期处理及 GLB / PLY loader | 构建缺依赖时无法打包；运行时产物不访问 CDN |
| Vite、TypeScript、`tsx` | 开发服务器、类型检查、测试执行 | 仅开发 / 构建需要，不是浏览器运行时依赖 |
| `@playwright/test` | `tests/browser.mjs` 浏览器回归与截图 | 需另行启动开发服务器；`npm test` 不运行该脚本 |

项目不依赖后端 API。用户文件只在本机处理；外部 URL 不是 GLB 资源的允许来源。

## 5. 边界与非目标

- 不提供账号、云端项目同步、服务端素材存储或真实扫描重建服务。
- 不支持 OBJ / FBX、外部 `.gltf` 资源、Gaussian Splat、视频或音频作为三维素材。
- 单图浮雕与内置参考重建不得表述为真实深度或原始扫描；自定义导入的区域统一为 `11`。
- `dist/`、`output/`、`submit/`、`node_modules/` 是构建、验收、提交暂存或依赖目录，不入库。
- `public/THIRD_PARTY_NOTICES.md` 是随构建分发的许可副本；`docs/` 保存仓内规范与许可文档。修改许可内容时两处需同步。

## 6. 变更影响面

| 改什么 | 必须同步 | 验证 |
|---|---|---|
| 项目字段、参数范围、照片 / 点数据编码 | `src/types.ts`、`src/project-io.ts`、`docs/ASSET_SPEC.md`、`docs/PROJECT_FORMAT.md` | `npm test`；重点运行 `tests/project-io.test.ts` |
| 内置几何、区域 ID、采样数量 | `models.ts`、`model-geometry.ts`、素材规范的区域表；必要时更新画面证据 | `npm test`；浏览器定点帧复核 |
| 着色器、时间阶段、镜头与后期 | `renderer.ts`、`main.ts` 的时间 / UI 联动 | `npm run build`；启动开发服务器后运行 `node tests/browser.mjs` |
| 页面结构与交互 | `index.html`、`style.css`、`main.ts` | 类型检查、构建及浏览器交互 / 响应式检查 |
| 构建与分发方式 | `vite.config.ts`、`package.json`、`README.md`、许可副本位置 | `npm run build`，并直接打开 `dist/index.html` 验证 `file://` |
| 文档入口或许可路径 | `README.md`、`docs/INDEX.md`、页面中的许可链接 | 本地 Markdown 链接与页面引用检查 |
