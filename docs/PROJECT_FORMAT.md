# Scan-Memories 文件格式与导入容错

本文说明当前实现支持的输入、`.scanmem.json` 项目契约和损坏文件行为。格式校验入口是 `src/project-io.ts`，界面接入点是 `src/main.ts`。

## 1. 支持的输入

| 输入 | 扩展名 | 大小/数量限制 | 处理结果 |
|---|---|---:|---|
| GLB 2.0 | `.glb` | 文件 ≤ 128 MiB；源顶点 ≤ 10,000,000；采样 ≤ 1,300,000 点 | 三角面按面积采样；点对象直接采样 |
| PLY | `.ply` | 文件 ≤ 128 MiB；元素 ≤ 10,000,000；标量值 ≤ 40,000,000 | 顶点直接采样；缺颜色使用中性色 |
| JPEG/PNG/WebP | `.jpg/.jpeg/.png/.webp` | 文件 ≤ 20 MiB；单边 ≤ 16384；像素 ≤ 40,000,000 | 片尾照片或单图 2.5D 浮雕 |
| 项目文件 | `.scanmem.json`/`.json` | UTF-8 ≤ 128 MiB | 恢复参数、文字、照片和 custom 点数据 |

所有文件只由用户通过文件选择器或拖放提供；应用不扫描目录，不上传文件，也不读取文件路径对应的其它本地文件。

## 2. GLB

- 容器必须是 `glTF` 2.0，JSON 块在前，最多一个 BIN 块。
- 拒绝 HTTP、HTTPS、`file:`、相对路径和脚本 URI；可移植文件只应使用内嵌 `data:` 资源。实现也允许当前页面上下文中的 `blob:`，但交付文件不应依赖它。
- 拒绝未列入白名单的扩展、循环节点、过深层级、外部纹理和实例化网格。
- buffers、bufferViews、accessors 的声明总量各受 128 MiB 预算约束；纹理每张 ≤ 20 MiB、总像素 ≤ 64,000,000。
- 支持静态 Mesh/Points、节点变换、顶点色、材质基色和基础纹理采样；不播放 GLTF 动画，不保留原始网格。
- 导入后统一归一化：最大包围盒边缩放到 3.5，最低 Y 移到 0，X/Z 中心移到 0。

## 3. PLY

- 文件头必须以 `ply` 开始，以 `end_header` 结束；支持 ASCII、binary little-endian、binary big-endian 1.0。
- `vertex` 必须存在且包含非列表 `x/y/z`。
- 颜色支持 `red/green/blue`、`diffuse_red/diffuse_green/diffuse_blue`、`r/g/b`、`diffuse_r/diffuse_g/diffuse_b`。
- uchar/ushort 颜色按 sRGB 转线性；浮点颜色按 [0,1] 解释；缺颜色使用中性 fallback。
- 面索引会校验，但最终演出使用顶点，不保留三角面。
- 当前预检读取前 64 KiB 文件头；超过该长度的合法头会被拒绝。

## 4. `.scanmem.json`

信封：

```json
{
  "schema": "scan-memories",
  "version": 1,
  "project": {},
  "asset": {}
}
```

`project` 字段：

| 字段 | 契约 |
|---|---|
| `version` | 固定 `1` |
| `title` | 字符串，≤ 120 字符 |
| `scene` | `lamp` / `botanical` / `custom` |
| `duration` | 10–120 秒 |
| `caption` | 纯文本，≤ 2000 字符 |
| `dateLabel` | 字符串，≤ 80 字符 |
| `photoDataUrl` | `null` 或 JPEG/PNG/WebP raster data URL；最长边 ≤ 1600 |
| `settings` | 数值范围、枚举和时间顺序见 [`ASSET_SPEC.md`](ASSET_SPEC.md) 第 7 节 |

时间顺序必须是 `revealEnd < disperseStart < photoStart < duration`。

`asset` 仅用于 `custom`：

```json
{
  "encoding": "float32-le",
  "name": "素材名",
  "count": 2,
  "positions": "base64...",
  "colors": "base64...",
  "regions": "base64...",
  "seeds": "base64..."
}
```

- 四组数据都是 little-endian float32；`positions/colors` 长度 = `count × 3`，`regions/seeds` 长度 = `count`。
- `count` 为 1–1,300,000 的整数；所有值必须有限；`regions` 全为 `11`；`colors/seeds` 在 [0,1]。
- JSON 拒绝未知字段、危险键、非普通对象和错误编码；文字按纯文本渲染，不作为 HTML 执行。

## 5. 损坏文件与降级行为

模型导入先校验扩展名、非空、大小和目标点数，再读取前 16 字节校验文件头，之后执行完整结构预检与解析。失败时不会用半份数据替换当前场景，也不会静默忽略。

| 错误码 | 含义 | 用户提示 |
|---|---|---|
| `UNSUPPORTED_TYPE` | 扩展名不是 PLY/GLB | 只支持 PLY 或 GLB |
| `EMPTY_FILE` | 空文件 | 模型文件为空，未导入 |
| `TOO_LARGE` | 超过 128 MiB | 模型须小于 128 MiB |
| `INVALID_TARGET` | 调用方目标点数无效 | 目标点数无效 |
| `INVALID_HEADER` | 文件头与扩展名不符或版本无效 | 当前场景未更改，可重新选择 |
| `CORRUPT_DATA` | 截断、越界、非有限值或解码失败 | 当前场景未更改，可重新选择 |
| `UNSUPPORTED_FEATURE` | 外部资源、未支持扩展等 | 当前场景未更改，可重新选择 |

连续导入时只有最新操作可以提交结果；旧操作完成后会被丢弃。该策略是“保留上次成功场景”，不是损坏片段部分抢救，也不是 Worker 流式解析。
