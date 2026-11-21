# GOTCHAS（坑点台账）

> 本文件由自进化协议维护：每次踩坑 / 修 bug 后追加到表尾，不删不改历史行。
> 路径优先 `local/agents/GOTCHAS.md`；存量 `docs/agents/GOTCHAS.md` 视为历史分片。
> 不得写密钥 / token / 口令 / 连接串；限制级内容只写指路，不摘正文。

| # | 坑点标题 | 触发场景 | 现象/报错 | 正确做法 | 首次发现日期 |
|---|---|---|---|---|---|
| 1 | 示例：把「探测不到」写成「缺失即故障」 | 干净检出 / CI 里读本地文件 | 报「文件缺失」，实际是设计上不入库 | 先查 `.gitignore` 与 `git ls-files`，再判定 | YYYY-MM-DD |
| 2 | 台账被父目录级 ignore 挡住，`!` 反包含写了不生效 | 本仓 `.gitignore` 原为 `（无 local 相关规则，本次新增）`，按 ledger-gate 要求往台账补行后执行 `git add` | `git check-ignore -v` 仍命中 `（无 local 相关规则，本次新增）`，`git add -n` 报 paths are ignored；台账长期只存在于本机，远端无该文件 | 按 ADR-0019 改四段式：`/local/*` → `!/local/agents/` → `/local/agents/*` → `!/local/agents/GOTCHAS.md` → `!/local/agents/REVISION_LOG.md`；验收以 `git add -n` 成功为准，且同目录 `.ledger-baseline.json` 等内部件必须仍被忽略 | 2026-11-12 |
| 3 | 给拖放区起局部变量 `const stage = $('stage')`，遮蔽了同文件里的 `ParticleStage` 实例 `stage` | 在 `src/main.ts` 接线画布拖放，随手用 `stage` 当 DOM 元素 | `tsc --noEmit` 报 4 条 `Property 'updateSettings' does not exist on type 'HTMLElement'`，另有 `render/capture` 同类错误；表面像“原有类型坏了”，实为局部遮蔽 | DOM 元素改用 `dropZone` 之类具名变量；`tsc` 报某个对象缺方法时，先查同作用域是否新声明了同名变量，再怀疑类型定义 | 2026-11-21 |
