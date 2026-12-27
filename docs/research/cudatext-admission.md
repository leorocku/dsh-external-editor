# CudaText 准入验证：关窗时未保存的修改（#4 阶段一）

**准入状态：未验证。** 两组启动方式均会无提示关闭，且未将最后的修改写入草稿文件。这曾是[原规则](https://github.com/leorocku/dsh-external-editor/blob/1802ce31f7017d81b8a7ac188aaf6f8c0b51a0a4/docs/adr/0003-set-the-rules.md#L13)下的阻塞项；修订后的 [ADR-0003 §1](../adr/0003-set-the-rules.md) 将关窗保护列为可选优化。实测结果不变，其余准入条件仍须验证。

## 2026-12-28 本机实测

Windows 11 Pro 10.0.26300，DSH 0.3.0-rc.5。`C:\Program Files\cudatext\cudatext.exe` 的 PE 版本为 `1.236.0.0`，随附历史首项为 `1.236.0`，程序内同时出现 `1.236.0.5` 和 `1.236.0.0`。测试时未开日常窗口，共用个人配置，仅打开一份草稿。

| 启动参数 | 保存与关窗结果 |
|---|---|
| `-n -nsl -nss -nh` | 依次保存 `AB`、`ABC`、空正文均成功。再键入 `D`，按 Alt+F4 直接退出，文件仍为 0 字节。 |
| `-n -ns -nh` | 保存 `AB` 后追加 `C`，截图显示 `ABC`。用户确认关窗无提示；进程退出后文件仍为 `AB`。 |

`user.json` 与 `default.cuda-session` 的哈希前后不变。日常窗口已打开、并发编辑、个人环境是否完整继承、启动器提前退出均未验证。

## 为什么换成 `-ns` 仍无提示

上游 `1.236.0.x` 标签为 [`.3`](https://github.com/Alexey-T/CudaText/tree/1.236.0.3)、[`.4`](https://github.com/Alexey-T/CudaText/tree/1.236.0.4)、[`.5`](https://github.com/Alexey-T/CudaText/tree/1.236.0.5)，没有 `.0`。以下以 `.5` 对照，不认定本机二进制与该提交完全一致。

- [参数解析](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_commandline.inc#L49-L66)：`-nsl` 禁用启动加载会话，`-nss` 将退出保存会话的开关置为禁用，`-ns` 同时设置两者。[退出保存逻辑](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_loadsave.inc#L224-L235)对非默认会话另有例外。保存会话不等于保存草稿文件。
- [整窗关闭判断](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain.pas#L3551-L3559)：有修改时，若 `ReopenSession`、`AutoSaveSession` 和 `HistoryItems[Text]` 均为真，就直接允许关闭，跳过 `DoDialogSaveTabs`。该判断不检查上述命令行开关，因此两种写法都不能强制弹出保存提示。
- 本机 `settings_default/default.json` 第 1075、1427、1447 行分别为 `ui_history_disabled: ""`、`ui_reopen_session: true`、`ui_auto_save_session: true`，个人 `user.json` 未覆盖这三项。对照[会话选项读取](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_loadsave.inc#L1713-L1719)和[历史项读取](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_loadsave.inc#L1895-L1897)，正好满足跳过提示的条件。

## 是否有其他原生启动方式

- [1.242.1.5](https://github.com/Alexey-T/CudaText/blob/4e9f708338b9de11382794e7ea3d3f640e5d1c2a/app/formmain.pas#L3916-L3926) 和[核查时的上游 HEAD](https://github.com/Alexey-T/CudaText/blob/6d376736ecc1c5f85a74ccd891c388ac99fe3852/app/formmain.pas#L3935-L3944) 仍保留相同判断。仅核查源码，未安装、实测新版。
- [关窗前事件](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain.pas#L3534-L3549)可供自动保存插件使用，但本机 `py` 目录未找到相应的 `on_close_pre` 或 `on_exit_pre` 实现。不能要求用户另装插件，也不能以关闭标签代替关闭整窗。
- 在已核查的[启动选项](https://github.com/Alexey-T/CudaText/blob/c72e7fa2634ab6f9015c2b7274bea99bfb291864/app/formmain_commandline.inc#L26-L74)中未找到只为本轮强制提示或保存到指定文件的参数。若上游改为弹出保存对话框，应重新实测保存、放弃和取消。
