# Issue #4 · 换电脑接手

在另一台 Windows 电脑上，用 DSH 打开 `leorocku/dsh-external-editor` 的 `fix-bugs-for-dsh0.3.0` 分支。把下面整段复制到新会话。

```text
请接手 https://github.com/leorocku/dsh-external-editor/issues/4，继续阶段五：真实 Windows DSH Desktop + CudaText 验收。先核对新机环境，再从 AC01、AC02 开始实际验证，不要只输出计划。

1. 核对基线
先执行 git status -sb 和 git log -5 --oneline，保留所有未提交修改。确认当前分支为 fix-bugs-for-dsh0.3.0，且包含 2806e53（0.4.0 候选版）。若分支或提交不符，先报告差异，不重置工作区。
先读 AGENTS.md、docs/agents/domain.md、GLOSSARY.md、docs/agents/issue-tracker.md，再读 docs/adr/ 下的 0001、0002、0003，及 docs/research/cudatext-admission.md、docs/research/native-session.md、README.md。按仓库约定读取工单最新完整正文及评论：
gh issue view 4 -R leorocku/dsh-external-editor --json number,title,body,labels,comments
以最新工单和当前分支 ADR-0003 为准。工单链接中的 1802ce3 是修订前版本。保存即回填，关窗才解锁；只认本轮指定文件最后成功保存的全文，允许为空。从未保存则保留原稿。无提示、不保存直接关窗允许；取消关闭不算关窗。不读取会话快照补稿，不自动发送。

2. 区分旧机证据和新机状态
旧机已完成原生准入、阶段二至四实现（7c2e467）及审查修复（bd7e282）。10 个 Host、23 个客户端离线测试和类型检查通过。新 Host 的原生 clean 用例通过，候选包在临时目录安装和入口检查通过。旧机随后由用户自行加载候选版，安装文件与构建一致、按钮可见，但尚未在真实 Desktop 验证 AC01–AC13，全部仍为未验证。不要把这些证据当成新机已安装或验收通过。
核实新机 Windows、DSH 运行时、CudaText 路径、版本和 SHA-256。旧机为 Windows 11 Pro 10.0.26300、DSH 0.3.0-rc.5、CudaText PE 1.236.0.0。用 Get-FileHash -Algorithm SHA256 -LiteralPath '实际的 cudatext.exe 绝对路径' 对照 docs/research/cudatext-admission.md 和 src/editor.ts 的准入指纹。版本号相同不等于二进制相同。指纹不符或个人环境不满足必需条件时，停止适配并报告证据和选项，不能直接放宽检查或改 ADR。需要重新准入时依工单阶段一执行。

3. 准备候选版
在仓库根目录用 Node.js 22 或更新版本执行 npm ci、npm test、npm run typecheck。local-release/ 和构建生成的 JS 不随 Git 同步。若需候选包，先创建 local-release/ 目录，再执行 npm pack --pack-destination local-release，不覆盖已有同名包。只读核对新机实际加载的插件；若未加载对应候选版，请我自行安装或切换，确认后继续。不要自行替换、卸载或重新安装在用插件。

4. 从断点执行验收
在专用空白测试对话输入 A，不发送，按 Ctrl+G；在专窗改成 AB，Ctrl+S，核对原输入框全文、只读、禁发和消息数，再保存 ABC 重复核对。若桌面工具返回 HOST_INPUT_DENIED 或其他拒绝，不得绕过；请我手动完成这一小段并反馈实际结果。旧机正是在此处暂停，尚未执行 AC01。随后按工单逐例完成 AC03–AC13，区分用户实测、工具实测、离线测试和源码分析。无提示模式只将不可用的弹窗操作标为不适用，不跳过 AC03、AC04。
只操作专用测试草稿、窗口和对话，不修改个人设置、不关闭无关窗口或会话、不覆盖真实工作现场。共用个人配置，不创建或复制私有配置目录。破坏性测试若无法安全隔离则停下说明。不要为验证发送真实消息。

5. 记录与交付
在 docs/research/cudatext-admission.md 追加新机环境、每例步骤、实际结果和证据，保留旧机记录。发现问题先补失败测试再最小修复，复跑相关单测、npm test 和 npm run typecheck，审查后在当前分支本地提交。明确列出仍未验证的项目，未通过完整验收不得宣称已支持。未经本次另行授权，不推送、不创建或合并 PR、不关闭 Issue。
```
