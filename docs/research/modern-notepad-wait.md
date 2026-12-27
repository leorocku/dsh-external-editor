# Windows 11 现代记事本：能否等到本轮草稿关闭？

**结论：不能把记事本的启动进程退出当作本轮对话草稿的关闭回执。** 本次核查的是公开资料，未启动 GUI；未核实 `notepad.exe --wait`、`notepad.exe /w` 或强制独立进程的参数有微软支持的语义，也未核实每扇窗口必有独立进程。这不等于断言这些参数在所有版本中均不存在，或所有窗口一定共享进程。

| 证据 | 能证明什么 | 不能证明什么 |
|---|---|---|
| [Windows Insider 产品团队公告，2023-01-19](https://blogs.windows.com/windows-insider/2023/01/19/tabs-in-notepad-begins-rolling-out-to-windows-insiders/) | Windows 11 Dev Channel 的记事本 11.2212.33.0 支持一窗多文件；可把标签拖入独立窗口，也可设置文件默认开在新窗口。 | “新窗口”是界面行为；公告没有承诺新 PID、每窗口一进程或等待特定文件。 |
| [Microsoft Learn：`start` 命令](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/start) | `start /wait` 的开关属于 `cmd` 的 `start`，等待应用结束。`start /separate` 面向 16 位程序，不支持 64 位平台。 | 两者都不是记事本参数，也没有按文件或标签等待的约定。 |
| [Microsoft Q&A：Follow-up questions about NotePad，2024-07-31](https://learn.microsoft.com/en-us/answers/questions/1848931/follow-up-questions-about-notepad) | 提问者转述此前关于逐文档关闭通知的答复，并追问有无变化；核查时页面没有答复。 | 微软托管的用户问题，不是产品组声明，也不能据此判定参数或 API 不存在。 |

**源码范围：** [微软 GitHub 组织内按仓库名检索 Notepad](https://github.com/search?q=org%3Amicrosoft+notepad+in%3Aname&type=repositories) 返回 XML Notepad 与 VS Code 的 Notepad++ 键位扩展，均非 Windows 11 现代记事本。此次未取得可归属于现代记事本发行版的命令行解析源码，不拿同名编辑器或旧版实现代证。

**对本项目：** 按 [ADR 0003《定规则》](../adr/0003-set-the-rules.md)，每次实际保存都同步；无法可靠确认本轮独立窗口关闭的编辑器不予支持，不能仅凭启动器退出就解锁。若另做实测，应注明记事本包版本、打开文件的设置、已有窗口状态，并区分启动 PID、窗口所属 PID、目标标签关闭与本轮窗口关闭的时刻。
