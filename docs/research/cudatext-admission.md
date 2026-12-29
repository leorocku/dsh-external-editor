# CudaText 准入验证：关窗时未保存的修改（#4 阶段一）

**阶段一原生准入：已通过（限本机版本、个人配置及 `-n -nsl -nss -nh`）。** 不代表 DSH 端到端验收通过。两组启动方式均会无提示关闭，且未将最后的修改写入草稿文件。修订后的 [ADR-0003 §1](../adr/0003-set-the-rules.md) 将关窗保护列为可选优化。

## 2026-12-28 本机实测

Windows 11 Pro 10.0.26300，DSH 0.3.0-rc.5。`C:\Program Files\cudatext\cudatext.exe` 的 PE 版本为 `1.236.0.0`，随附历史首项为 `1.236.0`，程序内同时出现 `1.236.0.5` 和 `1.236.0.0`。测试时未开日常窗口，共用个人配置，仅打开一份草稿。

| 启动参数 | 保存与关窗结果 |
|---|---|
| `-n -nsl -nss -nh` | 依次保存 `AB`、`ABC`、空正文均成功。再键入 `D`，按 Alt+F4 直接退出，文件仍为 0 字节。 |
| `-n -ns -nh` | 保存 `AB` 后追加 `C`，截图显示 `ABC`。用户确认关窗无提示；进程退出后文件仍为 `AB`。 |

首轮 `user.json` 与 `default.cuda-session` 的哈希前后不变。

## 2026-12-28 续测：同名草稿与逆序关窗（原生桌面，不是 DSH 验收）

复核 Windows 11 专业版 10.0.26300、运行时 DSH 0.3.0-rc.5、上述 CudaText PE 1.236.0.0。无日常进程。使用 `-n -nsl -nss -nh` 加绝对路径，共用个人配置，未另装插件。两份 `Gate_261228_020310.md` 分别位于临时目录下的 `one` 和 `two`，初始均为 `A`。

| 项目 | 结论 | 证据 |
|---|---|---|
| 冷启动、同名隔离、无需配套插件 | 已通过 | 核对命令行绝对路径及截图：两窗各一个草稿标签，标题相同，未恢复其他文件。第一窗 PID/HWND 17324/460334，第二窗 45336/3080296。个人 Project 侧栏可见，不等于打开其他文件。 |
| 快捷键、并发保存、逆序关闭 | 已通过 | 第二窗 Ctrl+S 后磁盘为 `A` / `A2`；第一窗保存为 `A1`，两窗均响应。桌面工具确认第二窗关闭，进程监测 07:54:45 仅 45336 退出，460334 仍响应；第一窗再保存为 `A13`，第二份仍为 `A2`。07:55:24 第一窗关闭，17324 退出。两份文件关窗前后各自哈希一致（末次保存后）。 |
| 个人设置和默认会话（无日常窗口） | 已通过 | 双窗测试前后 settings 下 12 个文件 SHA-256 一致，包括 user.json、plugins.ini、default.cuda-session 及备份、history.json。更早单窗测试跨人工交接时 history.json 指纹从 `BD3E79E4` 变为 `A82FADCE`，无交接前字段快照，原因不确定，不能声称从不写历史。 |
| 字体、字号、主题和已装插件继承 | 已通过 | 个人设置指定 JetBrains Maple Mono ExtraLight、14；文档字体对话框显示四号，字体名栏为空，已取消未应用。两窗行号、浅色界面和 Project 面板一致。08:17 用户对照确认字体、字号、主题和常用插件一致；未逐个执行所有插件。 |
| 日常窗口并存、日常工作现场保护 | 已通过 | 用户打开日常窗（14904/1836452），测试窗仅一个 Warm 草稿标签。桌面工具拒绝组合键后由用户 Ctrl+S，磁盘核实 `AB`。测试窗关闭后日常窗原句柄仍响应、未保存标记保留。上述 12 个文件前后 SHA-256 前 16 位均相同。 |
| 启动器提前退出与本轮关窗区分 | 已通过 | 短命 PowerShell 父进程 31132 退出后，核实子进程 33584 命令行含本轮绝对路径、HWND 30608566 仍响应，随后成功保存。UIA 核实该窗口真正关闭后 33584 消失，日常进程仍在。只跟踪已绑定真实主窗的专属编辑器进程，未绑定就退出不能认作正常关窗。 |
| 关窗时选择保存、放弃、取消 | 不适用 | 本机无提示关闭，仅这些操作不适用，AC03、AC04 的回填和解锁仍待 DSH 验收。 |

## 为什么换成 `-ns` 仍无提示

上游 `1.236.0.x` 标签为 [`.3`](https://github.com/Alexey-T/CudaText/tree/1.236.0.3)、[`.4`](https://github.com/Alexey-T/CudaText/tree/1.236.0.4)、[`.5`](https://github.com/Alexey-T/CudaText/tree/1.236.0.5)，没有 `.0`。以下以 `.5` 对照，不认定本机二进制与该提交完全一致。

- [参数解析](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_commandline.inc#L49-L66)：`-nsl` 禁用启动加载会话，`-nss` 将退出保存会话的开关置为禁用，`-ns` 同时设置两者。[退出保存逻辑](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_loadsave.inc#L224-L235)对非默认会话另有例外。保存会话不等于保存草稿文件。
- [整窗关闭判断](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain.pas#L3551-L3559)：有修改时，若 `ReopenSession`、`AutoSaveSession` 和 `HistoryItems[Text]` 均为真，就直接允许关闭，跳过 `DoDialogSaveTabs`。该判断不检查上述命令行开关，因此两种写法都不能强制弹出保存提示。
- 本机 `settings_default/default.json` 第 1075、1427、1447 行分别为 `ui_history_disabled: ""`、`ui_reopen_session: true`、`ui_auto_save_session: true`，个人 `user.json` 未覆盖这三项。对照[会话选项读取](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_loadsave.inc#L1713-L1719)和[历史项读取](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_loadsave.inc#L1895-L1897)，正好满足跳过提示的条件。

## 是否有其他原生启动方式

- [1.242.1.5](https://github.com/Alexey-T/CudaText/blob/4e9f708338b9de11382794e7ea3d3f640e5d1c2a/app/formmain.pas#L3916-L3926) 和[核查时的上游 HEAD](https://github.com/Alexey-T/CudaText/blob/6d376736ecc1c5f85a74ccd891c388ac99fe3852/app/formmain.pas#L3935-L3944) 仍保留相同判断。仅核查源码，未安装、实测新版。
- [关窗前事件](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain.pas#L3534-L3549)可供自动保存插件使用，但本机 `py` 目录未找到相应的 `on_close_pre` 或 `on_exit_pre` 实现。不能要求用户另装插件，也不能以关闭标签代替关闭整窗。
- 在已核查的[启动选项](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_commandline.inc#L26-L74)中未找到只为本轮强制提示或保存到指定文件的参数。若上游改为弹出保存对话框，应重新实测保存、放弃和取消。

## 阶段五：2026-12-28 验收记录

本机原生准入指纹 SHA-256：`C927F5FFE64B3E3A5F502B3DFB2BC371654E5FFF14D27AD1A86008EEA26E1744`。指纹只识别可执行文件，不能证明任意用户配置或未来版本都兼容。上游源码分析只解释行为，不计入桌面通过数。

2026-12-28 补充：另一台本机安装的 CudaText 1.237.3（`%USERPROFILE%\Programs\cudatext\cudatext.exe`，`history.txt` 首项为 `1.237.3`，PE 文件版本仍写 `1.236.0.0`）SHA-256 为 `16B63FC1B86C5211BF8CA5EA5F3B8E6CF148DF2F1B86A1F1E8AE734172685446`。该指纹只作为调研记录保留；插件运行期已不做哈希校验（见 [ADR-0004](../adr/0004-no-runtime-editor-version-gate.md)），此构建也未执行原生窗口验收，行为兼容性待实测确认。

**新 Host + 原生窗口**：`node native-acceptance.mjs clean` 实际启动 `Gate-clean_261228_082505.md`，PID 8172 / HWND 658776，确认已绑定；桌面工具关闭该窗，Host 最终读取 `A` 并确认清理。其余交互脚本未执行。阶段一人工按键和并发实测不是新 Host 的自动回填证明。

**DSH Desktop + 新插件：AC01–AC13 全部未验证。** 未替换在用插件。以下为[工单](https://github.com/leorocku/dsh-external-editor/issues/4)各例已有旁证，不能据此判定端到端通过。实测须逐例核对原输入框全文、锁定、消息数及其他对话；初始稿 `A`。

| 编号 | 已有旁证及仍需实测的重点 |
|---|---|
| AC01、AC02 | 原生 AB、ABC 落盘及离线连续回填通过；需验证真实输入框保持只读、禁止发送。 |
| AC03、AC04 | 原生无提示模式关窗；需验证保存 AB 后追加 C 仍为 AB、从未保存仍为 A，关窗后解锁。仅弹窗选项不适用。 |
| AC05、AC06 | 原生清空、离线空正文和末次保存通过；需验证真实清空和快速连存即关窗，无重复写入。 |
| AC07、AC08 | 离线异常退出、读取重试与恢复文件通过；需验证真实异常提示、解锁及文件保留。 |
| AC09 | 原生同名逆序关闭和日常窗共存分开验证；需两同名对话同秒启动且日常窗在场。 |
| AC10 | 离线验证刷新、版本冲突、复制、两种确认和确认期间变化；需验证真实卡片位置、权限与剪贴板。 |
| AC11、AC12 | 新 Host 不改稿关窗及离线不可用保护通过；需验证 Desktop 原稿、错误提示和入口。 |
| AC13 | 原生个人环境对照及离线命名通过；需验证有标题、无标题两种真实启动和文件名稳定性。 |
