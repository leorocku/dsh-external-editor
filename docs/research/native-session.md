# CudaText 原生会话能交回哪份草稿？

> **历史方案，已由 [ADR-0003](../adr/0003-set-the-rules.md) 取代。** 下文仅解释旧版。当前方案不读会话快照、不创建私有设置目录、不恢复未保存正文。见[准入与验收记录](cudatext-admission.md)。

**2026-12-08 · Windows · CudaText 1.237.3.0（`974a54d1`）· 源码核查，未启动编辑器、未做运行时测试。** 结论：正常关闭独立窗口时，可以从原生会话取回**仍然打开的指定草稿**，包括清空后的缓冲区与保存后又改过的文字。它不是「标签关闭回执」，也不是前一刻屏幕内容的快照。以下将上游行为与桥接端的建议分开。

## 去哪里读，什么时候读

- Windows 的系统后缀是空串。默认会话文件是 `-s=` 指定目录下的 **`default.cuda-session`**。同目录的 `history.json` 顶层 **`session`** 保存会话标识：默认情况下是 `"default.cuda-session"`，不是草稿正文。非默认会话还支持 `文件名|JSON内路径`，应用可把当前会话切走。[版本与系统后缀][suffix] · [默认名][default] · [历史文件名][historyfile] · [历史标识如何缩短][relative] · [实际路径解析][resolve] · [历史写入][history]
- 启动建议：每个请求独占新建设置目录、独立进程 `-n`，不使用 `-ns`、`-nsl`、`-nss`；私有设置启用 `ui_reopen_session`、`ui_reopen_session_cmdline`、`ui_auto_save_session`，`ui_history_disabled` 不含 `t` 或 `e`（可用 `"U"` 只禁存撤销数据）。设 `ui_session_save_interval: 0`、`ui_backup_sessions: 0`，避免把定时快照或备份认成最终交付。普通文件参数本会把启动加载切为 `NotGood`，由 `ui_reopen_session_cmdline` 恢复，不能用 `-ns` 代替隔离。[命令行解析][cli] · [选项归一化][normalize] · [历史字母表][letters] · [默认值、计时与容量][options]
- 自动保存、恢复、文本历史同时开启，关闭**窗口**会直接通过修改确认；最终退出在所有仍存活的标签上处理关闭事件，再保存历史和会话。正常关闭**标签**则先处理保存/放弃/取消，成功后从活动列表移除，即便后来关闭窗口也没有该标签的最终正文。[窗口关闭判定][window] · [最终写入][exit] · [标签关闭][tab]

## JSON 的判读规则

会话根既有界面状态，也有按 `000`、`001` … 命名的记录（不是数组）。普通编辑器 `kind: ""`，`file` 在 Windows 不作 `~` 折叠，`modified` 是布尔值；非联动双编辑器的另一半是子对象 `pair`，有自己的路径与状态。只按请求的完整私有草稿路径匹配，不能选活动标签、第一条记录、同名文件或任意嵌套 `text`。[枚举与格式][records] · [kind][kind] · [Windows 路径][collapse] · [配对编辑器][pair]

| 目标在正常窗口退出时的状态 | 私有桥接端能安全使用的来源 |
|---|---|
| 从未改动或已保存，含零字节的具名草稿 | 找到唯一、普通文本、`modified: false` 的目标记录后，才读**本请求创建的固定路径**。原生写入器会删去 `text`；不能把缺失理解为 `""`。仍须验证编码、文件边界和容量。 |
| 未保存，或 Ctrl+S 后继续输入 | `modified: true` 且 `text` 为字符串：直接用 JSON 字符串，不读取之前保存的磁盘内容；`text: ""` 是合法的清空结果。无需解码 Base64 或拼接 `ends`。 |
| 未命名且空、标签已关闭、另存为、路径或记录不唯一、非文本查看器 | 不猜目标、不从最近文件找回；对协议而言是**没有可确认的交付**。具名零字节文件不是这里的「空标签」；后者要求文件名为空。 |
| `modified: true` 但缺 `text`、类型异常、超过限制、退出异常、会话不完整 | 失败并保留恢复机会；不回传初始文本、上次保存版本、定时快照或备份。原生加载器用 `''` 作缺值默认，并不适合作外部协议的校验器。 |

依据：[空标签定义][empty] · [clean 记录删除正文][records] · [dirty 记录写入正文、换行与日期条件][text] · [加载器的缺值策略][reader]。`ui_session_max_text` 默认 **50,000,000 字符**，与桥接端 UTF-8 **字节**上限无关；原生写文件时还会吞掉部分 I/O 异常。成功的退出码不能证明产物完整。[容量说明][options] · [写入失败处理][flush]

## 编码与字面 U+FEFF

`enc` 是当前编辑器的 `EncodingName`，启用编码历史才写。`utf8` / `utf8_bom` 是命令行别名，不是会话值；编辑器对应名称为 `UTF-8` / `UTF-8 with BOM`。**dirty 正文是 Unicode 字符串**，与上次把文件存成哪种编码无关；**clean 没有正文**，`enc` 只能说明编辑器当时的编码，不能证明字节未被外部改写。若只承诺 UTF-8，应拒绝缺失、未知或非 UTF-8 的 clean 编码，不能因为字节碰巧能按 UTF-8 解码就接收（例如某些 UTF-16 内容也能通过）。[编码键][enc-key] · [编码写入条件][enc-write] · [别名][aliases] · [编辑器编码名][names]

- `enc: "UTF-8"`：严格解码，**不**自动吞掉字面 U+FEFF。`enc: "UTF-8 with BOM"`：若支持它，先验证并移除**一个**签名 `EF BB BF`，再严格解码剩余字节并保留其中的 U+FEFF。dirty 的 JSON `text` 一律不剥首字符。
- 输入端也要处理：普通无签名 UTF-8 种子若恰好以 U+FEFF 开头，物理字节与签名相同。`-e=` 在打开文件后才应用，变更编码还可能重读；编辑器的重读即使禁用内容探测，也会识别签名并跳过相应字节。要支持这种输入，可约定「种子带一个真实签名，`-e=utf8_bom`」，使随后的字面 U+FEFF 成为第二个；否则明确拒绝这一输入。若采用这个约定，种子磁盘容量应另计那三个协议字节。[打开顺序][open] · [设置编码与重读][reload] · [ATSynEdit 读取签名][bom]
- 原生 dirty 正文不是原文件字节副本。对应时期的 ATSynEdit 在 `Ed.Text` 路径将换行写成 LF；若需要保存原有混合换行或某个编码的精确字节，不能依赖这个协议。[取文本][gettext] · [默认行为][flat] · [LF 与末尾换行][lf]

## 桥接端应拒绝什么

只接受本轮新目录里、正常退出后读到的约定产物。若用 `history.json` 核对当前会话，只与预期默认标识比较，**不要沿里面的任意路径去读取**。对会话文件本身设置独立读取上限（JSON 转义会膨胀，还可能有别的标签）；限定结构、精确目标及结果字节数，读固定草稿前检查文件仍在私有边界内。原生会话没有可信的标签生命周期 ID 或单调的「完成」标记：关闭后再重开同一路径、用户手工保存/切换会话等，单靠最后一张快照无法还原中间事件。若要求关标签就交回当时屏幕文字，需编辑器事件配合；不要用定时快照冒充。[写入与清理][records] · [退出后落盘][flush] · [项目会话可切换为嵌套目标][project]

建议实机验收：从未编辑、具名空文件、清空未保存、保存后又编辑、切换编码后保存、字面 U+FEFF、其他同名标签、先关目标标签、另存为、强杀。以上是源码依据及验收建议，不是这些场景已经跑通的声明。ATSynEdit 链接固定到 CudaText 发版日之前的依赖源码，作为实现旁证，非安装二进制构建锁定证明。

[suffix]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_msg.pas#L18-L33
[default]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_globdata.pas#L151-L157
[historyfile]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_globdata.pas#L1849-L1854
[relative]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_globdata.pas#L2906-L2921
[resolve]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_globdata.pas#L3962-L3973
[history]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L213-L233
[cli]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_commandline.inc#L21-L76
[normalize]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L1727-L1733
[letters]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/settings_default/default.json#L1049-L1072
[options]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/settings_default/default.json#L1422-L1457
[window]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain.pas#L3681-L3715
[exit]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain.pas#L3340-L3365
[tab]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_tab_proc.inc#L385-L438
[records]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L375-L438
[kind]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L456-L464
[collapse]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_globdata.pas#L1563-L1580
[pair]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L503-L537
[empty]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/form_frame.pas#L2591-L2599
[text]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L474-L495
[reader]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L719-L755
[flush]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_loadsave.inc#L552-L583
[enc-key]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/form_frame.pas#L585
[enc-write]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/form_frame.pas#L4153-L4157
[aliases]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/proc_globdata.pas#L938-L949
[names]: https://github.com/Alexey-T/ATSynEdit/blob/a6a5b8b7ec101172ccbe7c953fbd4df00d411637/atsynedit/atsynedit.pas#L2358-L2368
[open]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain_commandline.inc#L224-L242
[reload]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/formmain.pas#L6423-L6444
[bom]: https://github.com/Alexey-T/ATSynEdit/blob/a6a5b8b7ec101172ccbe7c953fbd4df00d411637/atsynedit/atstrings_load.inc#L966-L1024
[gettext]: https://github.com/Alexey-T/ATSynEdit/blob/a6a5b8b7ec101172ccbe7c953fbd4df00d411637/atsynedit/atsynedit.pas#L9618-L9627
[flat]: https://github.com/Alexey-T/ATSynEdit/blob/a6a5b8b7ec101172ccbe7c953fbd4df00d411637/atsynedit/atstrings.pas#L1509-L1519
[lf]: https://github.com/Alexey-T/ATSynEdit/blob/a6a5b8b7ec101172ccbe7c953fbd4df00d411637/atsynedit/atstrings.pas#L1533-L1575
[project]: https://github.com/Alexey-T/CudaText/blob/974a54d16d9404bc250acc3dc117a7fd23627f4f/app/py/cuda_project_man/__init__.py#L2203-L2205
