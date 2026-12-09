# GOTCHAS（坑点台账）

> 本文件由自进化协议维护：每次踩坑 / 修 bug 后追加到表尾，不删不改历史行。
> 路径优先 `local/agents/GOTCHAS.md`；存量 `docs/agents/GOTCHAS.md` 视为历史分片。
> 不得写密钥 / token / 口令 / 连接串；限制级内容只写指路，不摘正文。

| # | 坑点标题 | 触发场景 | 现象/报错 | 正确做法 | 首次发现日期 |
|---|---|---|---|---|---|
| 1 | 示例（模板保留）：把「探测不到」写成「缺失即故障」 | 干净检出 / CI 里读本地文件 | 报「文件缺失」，实际是设计上不入库 | 先查 `.gitignore` 与 `git ls-files`，再判定 | — |
| 2 | `local/` 台账被父目录级 ignore 挡住 | 本仓 `.gitignore` 当前无 `/local/` 规则，两份台账已被 git 跟踪；历史补行时曾遇 `git add` 被忽略 | `git check-ignore -v` 命中忽略规则、`git add -n` 报 paths are ignored | 现行直接 `git add` 即可；若未来引入 `/local/*`，按 ADR-0019 四段式放行，验收以 `git add -n` 成功为准 | 2026-11-12 |
| 3 | 给拖放区起局部变量 `const stage = $('stage')`，遮蔽了同文件里的 `ParticleStage` 实例 `stage` | 在 `src/main.ts` 接线画布拖放，随手用 `stage` 当 DOM 元素 | `tsc --noEmit` 报 4 条 `Property 'updateSettings' does not exist on type 'HTMLElement'`，另有 `render/capture` 同类错误；表面像“原有类型坏了”，实为局部遮蔽 | DOM 元素改用 `dropZone` 之类具名变量；`tsc` 报某个对象缺方法时，先查同作用域是否新声明了同名变量，再怀疑类型定义 | 2026-11-21 |
| 4 | clean 命令依赖仓库外的 PowerShell 脚本 [sig:clean-command-external-path] | 从新克隆或 macOS/Linux 项目目录运行清理命令 | `../scripts/clean-build-artifacts.ps1` 不随仓库发布，且依赖 Windows 盘符与 `robocopy` | 将清理器跟随项目版本控制，使用 Node 文件系统并把可恢复备份放到项目根目录之外；用临时目录验证 dry-run、保护路径和恢复副本 | 2026-12-09 |

> 现行状态（2026-11-29）：本仓 `.gitignore` 无 `/local/` 规则，`local/agents/GOTCHAS.md` 与 `REVISION_LOG.md` 均已被 git 跟踪，编辑后正常 `git add` 即可；第 2 行的四段式规则是 2026-11-12 的历史修复记录，不再是当前配置。
