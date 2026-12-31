# 多编辑器阶段一 · 换电脑接手

在另一台 Windows 电脑上，用 DSH 打开 `leorocku/dsh-external-editor` 的 `feat/multi-editor-stage1` 分支。把下面整段复制到新会话。

```text
请接手 https://github.com/leorocku/dsh-external-editor/issues/6，完成多编辑器阶段一的 DSH Desktop 真实验收。先核对新机环境，再实际验证配置页和 Sublime Text 流程，不要只输出计划。

1. 核对基线
先执行 git status -sb、git fetch --all --prune、git log -5 --oneline，保留所有未提交修改。确认当前分支为 feat/multi-editor-stage1，且 HEAD 包含 2c09409（feat: 接入编辑器适配器并支持配置默认编辑器）。该分支从 adr-0005-external-tool-info-cache 切出，包含 ecd3acd、6b26ff7。若分支或提交不符，先报告差异，不重置工作区。
先读 AGENTS.md、docs/agents/domain.md、GLOSSARY.md、docs/agents/issue-tracker.md，再读 docs/adr/ 下的 0001 至 0005，及 docs/research/cudatext-admission.md、docs/research/sublime-admission.md、README.md。按仓库约定读取最新工单：
gh issue view 6 -R leorocku/dsh-external-editor --json number,title,body,labels,comments
gh issue view 7 -R leorocku/dsh-external-editor --json number,title,body,labels,comments
Issue #6 是阶段一 spec，包含已确认的适配器接口、配置字段和测试缝；Issue #7 是 Sublime Text 3/4 同时安装时默认选择的 backlog。不要把旧机记录当成新机验收结论。

2. 旧机已经做了什么
旧机为 Windows 10 Pro 10.0.19045、DSH 0.3.0-rc.5、Sublime Text 3 build 3211（C:\Program Files\Sublime Text 3\sublime_text.exe）。阶段一代码已提交并推送在 feat/multi-editor-stage1 的 2c09409：新增编辑器适配器层、CudaText/Sublime 两个适配器、按编辑器分槽的路径缓存、可动态更新的配置字段 editor/cudatextExecutable/sublimeExecutable，以及插件行配置页。旧 executable 字段不再读取，迁移到 cudatextExecutable。
旧机离线验证：15 个 Host 测试、24 个 client 测试和 npm run typecheck 通过；npm pack --dry-run 包含 editors.js。真实 Sublime Text 3 上已实测独立窗口打开、按窗口句柄销毁判断关闭，以及 Host 侧打开→回填→关窗→ack 流程（保存是直接写草稿文件模拟的，不是实际按 Ctrl+S）。Sublime Text 4 本机未安装。以上都只是旧机证据，不能当成新机已安装或验收通过。

3. 准备候选版
在仓库根目录用 Node.js 22 或更新版本执行 git pull --ff-only 后，再执行 npm ci、npm test、npm run typecheck。local-release/ 和构建生成的 JS 不随 Git 同步。若需候选包，确认 local-release/ 中没有同名文件后，再执行 npm pack --pack-destination local-release；若已有同名包，不要覆盖，换目录打包或向我确认版本号处理。只读核对新机实际加载的插件；若未加载对应候选版，请我自行安装或切换，确认后继续。不要自行替换、卸载或重新安装在用插件。

4. 新机验收内容
先核实新机 Windows、DSH 运行时、CudaText 路径和版本（README 基线 CudaText 1.237.3），以及 Sublime Text 3/4 的安装路径和版本。若新机没有 Sublime Text 3 或 4，先如实记录，不要编造版本；需要安装时先问我。

按以下顺序实测，只操作专用测试对话、草稿和窗口：
- 配置页：在 DSH 插件页打开 dsh-external-editor 的配置入口，确认默认编辑器下拉显示 CudaText 和 Sublime Text、默认值为 CudaText、两个路径输入存在；保存 Sublime 作为默认并填写路径，确认配置写入且后续打开生效；确认清除路径恢复自动查找，未保存离开不落盘。若配置页不出现，重点核对 plugins.row.config 的 key `dsh-external-editor#dsh-external-editor` 和 settings 命名空间 `dsh-external-editor` 是否与当前 DSH 版本一致，报告实际差异，不要猜。
- Sublime Text 3 端到端：在专用测试对话输入 A 不发送，打开外部编辑；确认独立 Sublime 窗口、原输入框只读和禁发；在 Sublime 中实际修改为 AB 并按 Ctrl+S，核对原输入框回填全文 AB；确认只关标签页不解除锁定，关闭整扇窗口才解除；再验证保存 AB 后追加 C 不保存直接关窗，结果仍是 AB；确认异常退出与正常关闭目前无法区分的限制是否仍然存在。
- 回归 CudaText：确认旧配置字段 executable 不再读取，改用 cudatextExecutable 后路径生效；自动查找、打开窗口、保存回填、关闭解锁至少走通一遍。Issue #4 的 AC01–AC13 仍未完成，除非用户另行要求，不要把本次阶段一验收等同为完整 Desktop 验收。
- Sublime Text 4：如果新机可安装或已有 Sublime Text 4，单独按 ADR-0003 验证独立窗口、保存回填、关窗判定；同时安装 3 和 4 时按查找顺序使用第一个候选，不要自行加版本优先规则，见 Issue #7。

5. 记录、修复与交付
把新机环境、每例步骤、实际结果和证据追加到 docs/research/sublime-admission.md，保留旧机记录；更新 README 的 Sublime 验证状态前先确认实测结果。发现问题先补失败测试再最小修复，复跑相关单测、npm test、npm run typecheck 和 npm pack --dry-run，审查后在当前分支本地提交。明确列出仍未验证的项目，未通过完整验收不得宣称已支持。阶段一验收通过后再和我确认是否补写 ADR-0006（记录适配器接入、默认编辑器配置，以及阶段二会话选择仅存 Host 进程内存、DSH 重启回落默认编辑器）。未经本次另行授权，不推送、不创建或合并 PR、不关闭 Issue。不要为验证发送真实消息，不修改个人设置，不关闭无关窗口或会话，不覆盖真实工作现场。
```
