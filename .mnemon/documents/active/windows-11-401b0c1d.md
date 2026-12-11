---
id: "401b0c1d-d170-4af3-98cb-beaf9cbb33d4"
title: "Windows 11 记事本：公开资料未确认按草稿关闭等待"
description: "区分记事本参数、新窗口设置和 Windows 启动器等待的证据边界。"
status: "active"
created_at: "2026-12-10T22:30:39.544Z"
updated_at: "2026-12-10T22:30:39.544Z"
content_hash: "30ac50e7be7a55dbbf4fca294edf804c9a80d80bba29ac36c097b7070a00e33b"
source_paths:
  - "docs/research/modern-notepad-wait.md"
session_ids:
  - "mnemon-review-v1-60587dd7-399e-4e61-bf82-4f9700281416"
memory_body_ids:
  []
---

**记事本可以打开并保存草稿，但不能列为已验证支持自动解锁的编辑器。** 未找到微软公开文档或对应发行版源码，确认 `notepad.exe --wait` 或 `/w` 会等到指定文件关闭。这是未获验证，不是断言所有版本都没有这些参数。

- [记事本产品组公告](https://blogs.windows.com/windows-insider/2023/01/19/tabs-in-notepad-begins-rolling-out-to-windows-insiders/)确认 11.2212.33.0 支持一窗多文件、标签拖出和默认新窗口。它没有承诺一窗一进程；草稿标签移走后，即使能识别原窗口，也不能用它的关闭代表草稿关闭。
- [`start /wait`](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/start) 是 `cmd` 的启动选项，不是记事本参数。等待应用退出与等待某个文件关闭是两种契约。改走文件关联也不补足该契约：[ShellExecuteEx 的句柄说明](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/ns-shellapi-shellexecuteinfow)指出，即使请求进程句柄，某些启动方式也不返回句柄。

本次没有做 Windows 11 现代记事本 GUI 实测；本机经典版不能代证。若要把某一发行版列入支持范围，按验收记录 `92eaf6bd-5b1c-469c-a8e4-d85b64d20d92` 保留无关文件，只关闭草稿；记录包版本、打开设置、启动 PID、窗口所属 PID 和目标标签关闭时刻。此前仅按实际保存同步正文，不用启动器退出解除只读。详见[核查记录](<docs/research/modern-notepad-wait.md>)。
