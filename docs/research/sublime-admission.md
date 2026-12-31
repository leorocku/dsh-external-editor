# Sublime Text 准入验证（阶段一）

状态：**部分通过**。独立窗口、按窗口判断关闭和 Host 侧打开/回填/关窗流程已在本机 Sublime Text 3 上实测通过；Sublime Text 内的实际保存、DSH 端到端流程和 Sublime Text 4 尚未验证。

## 2026-12-31 本机实测

- 环境：Windows 10 Pro 10.0.19045，DSH 0.3.0-rc.5。
- 程序：`C:\Program Files\Sublime Text 3\sublime_text.exe`，PE 文件版本与产品版本均为 3211（Sublime Text 3）。
- 测试时已有一个日常 Sublime Text 进程和窗口在运行；测试只操作标题包含本轮唯一草稿文件名的窗口，未关闭日常窗口。

| 项目 | 结论 | 证据 |
|---|---|---|
| 查找来源 | 已通过 | 卸载项 `DisplayName` 为 `Sublime Text 3`，`InstallLocation` 为 `C:\Program Files\Sublime Text 3\`，`DisplayIcon` 指向 `sublime_text.exe`；本机未发现 `App Paths\sublime_text.exe` 键。适配器脚本从卸载项取出可执行文件。 |
| 独立窗口 | 已通过 | `sublime_text.exe -n <唯一定名草稿>` 在已有进程运行时新开一扇独立窗口，标题包含完整草稿路径（`…\dsh-admission-9863bb41.md - Sublime Text (UNREGISTERED)`）。启动器进程随即退出，窗口属于原有 `sublime_text` 进程，进程数没有增加。 |
| 不按进程退出判关窗 | 已通过 | 关闭测试窗口后，`sublime_text` 进程仍在运行；新窗口的启动器也没有保持存活。 |
| 按窗口销毁判关窗 | 已通过 | 用 Win32 `EnumWindows` 按草稿文件名找到本轮窗口句柄，向该句柄发送 `WM_CLOSE` 后只有这一扇窗口消失，日常窗口保留。适配器真实调用测试：绑定耗时约 3.6 秒，关窗后 `closed` Promise 解析为 `true`。 |
| 关窗保护 | 不适用/未验证 | Sublime Text 默认关闭未保存草稿时不弹提示；属于 ADR-0003 允许的可选优化，不列为准入条件。 |
| 保存回填与 Host 流程 | 部分通过 | 用真实 `createEditor` + Sublime Text 适配器打开 `Gate-sublime` 窗口后，直接写入草稿文件模拟保存：窗口打开期间 `status` 回填 `AB`；关闭窗口后 `status` 变为 `ready`，`ack` 清理草稿目录通过。未在 Sublime Text 内实际按 Ctrl+S。 |
| DSH Desktop 端到端（输入框锁定、回填显示） | 待验证 | 尚未替换在用插件并在 DSH Desktop 中输入框里逐例验收。 |
| 异常退出与正常关闭的区分 | 待验证 | 当前适配器按窗口句柄销毁判结束，窗口因进程崩溃消失与正常关窗都会得到同一结果，尚不能区分异常退出。 |
| Sublime Text 4 | 未验证 | 本机未安装 Sublime Text 4，查找顺序和窗口行为需另装后实测。 |

## 实现结论

- Sublime Text 启动器会提前退出，窗口关闭后进程也可能存活，所以 CudaText 的“子进程退出即关窗”不能复用。
- Sublime Text 适配器用 `sublime_text.exe -n <草稿>` 启动；用静态 PowerShell 脚本枚举顶层窗口，按本轮草稿文件名匹配可见窗口并绑定窗口句柄，再轮询该句柄直到销毁。
- 同时安装 Sublime Text 3 和 4 时默认选哪个版本暂不决定，见 [backlog #7](https://github.com/leorocku/dsh-external-editor/issues/7)；当前按查找顺序使用第一个候选。
