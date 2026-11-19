# Scan Memories 素材制作规范 v1

适用：向本工具导入新场景，或按内置样例标准制作可演出素材。本规范与 `src/project-io.ts`、`src/types.ts` 的校验对齐；代码变更时同步修订本文。

## 1. 交付包结构

一个场景建议交付以下文件，命名使用 kebab-case：

```
<scene-id>/
  <scene-id>.glb 或 <scene-id>.ply   # 三维几何/点云，二选一
  <scene-id>-photo.jpg               # 片尾记忆照片，jpg/png/webp
  <scene-id>.scanmem.json            # 可选：预编排项目文件
  provenance.json                    # 来源与许可记录
```

`scene-id` 只用作文件管理；导入后场景类型固定为 `custom`，不会自动变成 `lamp`/`botanical`。

## 2. 坐标、单位与归一化

- 右手坐标系，Y 向上；模型“地面”应位于最低 Y。
- 制作时可用米制；导入器会统一归一化：最大包围盒边缩放到 **3.5**，最低 Y 移到 **0**，X/Z 中心移到 **0**。
- 因此主体高度建议控制在 2.5–3.5 归一化单位内；内置台灯约 3.0、植物约 3.2。
- 坐标必须全部有限；NaN/Infinity 会被拒绝。
- 不可见背面允许建模拟合，但必须在 provenance 中注明“拟合”，不得冒充原始扫描。

## 3. 几何格式与硬限制

| 项 | 要求 |
|---|---|
| 格式 | `.glb`（嵌入资源）或 `.ply`（ASCII / binary little/big endian） |
| 文件大小 | ≤ 128 MiB |
| 点数上限 | 1,300,000；超出按目标点数采样 |
| GLB 资源 | 只允许内嵌 buffer/data URI；**拒绝任何外部 URI** |
| GLB 预算 | buffers、bufferViews、accessors 各自总量 ≤ 128 MiB；纹理 ≤ 20 MiB 且总像素 ≤ 64,000,000 |
| PLY 属性 | 必须有 `x/y/z`；颜色可用 `red/green/blue`（uchar）或浮点颜色；缺颜色时用中性 fallback |
| 不支持 | `.gltf` 外部文件、OBJ/FBX、Gaussian Splat（`.splat/.ksplat`）、SVG、音频 |

GLB 网格按三角面面积采样成点；PLY 直接取顶点。两者都生成确定性 `seeds`。

### 单图 2.5D 浮雕（MVP）

- 入口：“单图生成 2.5D”，输入 JPEG/PNG/WebP（限制同照片）。
- 解码后最长边缩到 512 采样；透明像素（alpha < 128）跳过；点数 ≤ 300,000 且不超过可用像素。
- 深度为启发式浮雕：`z = (亮度 - 0.5) × 0.55 + 中心隆起 × 0.18 + 微噪声`，**不是真实深度估计**。
- 生成 custom 场景，默认 `cameraOrbit = 0`、`motion = wind`、弱流动；建议正面观看，旋转会暴露片状结构。
- 同一图片会同时作为片尾记忆照片；项目可保存/重开。
- 适用：快速把单张照片变成可演出粒子浮雕。不适用：需要真实背面/自由视角的场景。

## 4. 颜色与材质

- 缓冲区颜色为 **线性 RGB**，范围 [0,1]。
- PLY 的 uchar 颜色按 sRGB 转线性；GLB 顶点色/材质/纹理按线性处理。
- 颜色应保留局部照明、纹理与噪声；不要用单一纯色或全体渐变替代材质。
- 高亮只交给渲染器 bloom；素材本身不要做过曝发光色。

## 5. 区域 ID（regions）

- 导入的 `custom` 场景所有点 region 固定为 **11**，运动使用通用参数。
- 内置样例使用以下分区（仅供制作内置级场景时参考；当前导入器不保留自定义分区）：

| ID | 含义 | ID | 含义 |
|---:|---|---:|---|
| 0 | 地面/土块 | 6 | 根系 |
| 1 | 瓶体 | 7 | 茎 |
| 2 | 灯座 | 8 | 叶 |
| 3 | 支架/横轴 | 9 | 花 |
| 4 | 灯罩 | 10 | 次级植被 |
| 5 | 拉链 | 11 | 自定义/通用 |

若需要“按部件释放/生长”的自定义场景，需先扩展导入器保留 region 属性，再修订本表。

## 6. 照片

- 格式：JPEG / PNG / WebP；扩展名、MIME、文件头必须一致。
- 大小 ≤ 20 MiB；单边 ≤ 16384；总像素 ≤ 40,000,000。
- 导入后最长边缩到 **1600**，保持原纵横比，不裁切。
- 建议比例：台灯类约 3:4，植物类约 2:3；片尾按原比例显示。
- 照片必须与场景主体对应；不得用无关图库图冒充。

## 7. 项目文件契约

信封：`{ "schema": "scan-memories", "version": 1, "project": {...}, "asset": {...}? }`

`project` 字段：

| 字段 | 类型/限制 |
|---|---|
| version | 固定 1 |
| title | 字符串 ≤ 120 |
| scene | `lamp` / `botanical` / `custom` |
| duration | 10–120 秒 |
| caption | ≤ 2000；纯文本，换行用 `\n` |
| dateLabel | ≤ 80 |
| photoDataUrl | null 或内嵌 raster data URL |
| settings | 见下表 |

`settings` 数值范围：

| 参数 | 范围 | 参数 | 范围 |
|---|---|---|---|
| pointSize | 0.4–3.2 | revealEnd | 1–12 |
| intensity | 0.3–2 | disperseStart | 3–20 |
| turbulence | 0–1.5 | photoStart | 10–24 |
| flowStrength | 0–2 | cameraOrbit | 0–1.5 |
| speed | 0.25–2 | exposure | 0.3–2 |

枚举/格式：`quality = standard|high`；`motion = vortex|wind`；`background = #RRGGBB`。

时间轴必须满足：`revealEnd < disperseStart < photoStart < duration`。

`asset`（仅 custom）：`encoding="float32-le"`，含 `name/count/positions/colors/regions/seeds` 的 base64；count 与数组长度必须精确匹配，regions 全为 11，全部有限。

## 8. 来源与许可（provenance.json）

每个场景至少记录：

```json
{
  "scene": "scene-id",
  "author": "",
  "source": "原创 / 扫描 / 视频重建拟合 / 第三方",
  "license": "自有 / CC0 / CC-BY-4.0 / 待确认",
  "photo_rights": "",
  "processed": "归一化/采样/颜色转换/背面拟合",
  "notes": ""
}
```

- 参考视频裁出的照片仅作本地对照，**未确认公开再发布许可**。
- 不冒用原作者署名（如 `Designed by YOUNG`）；公开作品前替换为有权使用的素材。
- 许可未核验的素材不进入公开发行包。
- 内置场景自 2026-11-13 起不随附参考照片（原照片已从发布包移除）；需要片尾照片时导入自己有权使用的图片。

## 9. 制作与验收清单

交付前逐项确认：

- [ ] 稳定态轮廓可信：主体部件齐全，不用基础几何体玩具化替代。
- [ ] 扫描质感：边缘有缺失/噪声，颜色保留局部照明与纹理。
- [ ] 动效四阶段可辨：显形 → 停留 → 释放/风场 → 照片记忆。
- [ ] 照片与主体配对正确，比例不被裁切。
- [ ] 时间轴顺序合法，重播/前后拖动可复现同一画面。
- [ ] 1920×1080 下 ≥ 30 fps；console 零错误；无外部资源请求。
- [ ] 1920 / 1366 / 390 三视口无横向溢出，控件可达。
- [ ] 与参考并排截图评分：权重和 100%，要素命中率与观感相似度分开报。
- [ ] provenance 与许可齐全；拟合/降级明确标注。

## 10. 当前边界

- 不支持 Gaussian Splat、外部纹理、音频、云端重建。
- custom 场景暂不支持按部件分区运动；需要时先扩展导入器。
- 单图导入仅为 2.5D 亮度浮雕，不能恢复真实深度/背面；真 3D 需模型/点云或多视角摄影测量。
- 本规范是制作契约，不是画质保证；视觉达标以并排对照验收为准。
