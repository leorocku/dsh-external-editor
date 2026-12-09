# CudaText：一个窗口内，按标签把草稿还给 DSH 会话

**结论：可以复用窗口，但不能靠等待 CudaText 进程来等待标签。** 每轮外部编辑使用独立草稿文件和请求号；CudaText 侧用 Python 插件识别受管标签，在 `on_close` 时给 DSH 发该请求的完成回执。`on_close_pre` 只是关闭意图，普通保存也不是完成。没有编辑器侧插件时，可复用窗口，但应让用户显式「取回草稿」，不能宣称检测到了关标签。[CLI 帮助](https://github.com/Alexey-T/CudaText/blob/1.241.1.0/wiki/CudaText.md#L165-L197) · [事件契约](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L10-L43)

## 复用窗口：启动器退出不表示编辑完成

- 先准备两个实际存在、路径不同的文件，分别以 `cudatext.exe "<草稿绝对路径>"` 打开。`ui_one_instance` 默认 `true`，但用户可关闭；不要传 `-n`，它强制开新窗。Windows 不支持用 `-id=name` 挑选实例组；不能承诺在任意用户配置或多个独立实例下精准选中某一扇窗口。[配置读取](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/proc_globdata.pas#L4087-L4107) · [官方参数列表](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext.wiki#L147-L178)
- 有既有实例时，新进程走转发后退出的路径；若它是首次启动的主进程，等到的则是整窗退出。Windows 接收端只是处理参数、打开文件并将窗口置前，且可能因当前不允许打开文件而直接返回。两条路径均没有面向调用方的「这个文件已关闭」回执；启动器退出甚至不能当作标签已成功打开的确认。[入口](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/cudatext.lpr#L21-L35) · [Windows 接收端](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_commandline.inc#L295-L324)
- **`--wait` 不是所核版本支持的参数；`-w` 不是缩写。** 有定义的是 `-w=left|top|width|height`（窗口位置和大小）；未识别的 `-` 开头参数在文件处理阶段被跳过。因而「加了 `--wait` 也能打开文件」不能验证等待功能。监视临时文件的写入只能看到保存：保存而不关、未修改就关、不保存就关都足以让它误报或漏报。[几何参数解析](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_commandline.inc#L27-L46) · [跳过未知参数](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_commandline.inc#L212-L237) · [保存与关闭分属不同事件](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L26-L35)

## 关闭的精确含义

Python 事件插件可以在自身清单中订阅事件。回调参数 `ed_self` 才是事件源；全局 `ed` 是焦点编辑器，不能用来判断关闭的是哪份草稿。`on_close` 在真正销毁编辑器之前调用，适合当场读取文本，不宜留着编辑器对象稍后再读。[订阅与事件参数](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L10-L32) · [析构派发](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/form_frame.pas#L2517-L2536)

| 用户操作 | 实际行为 | 对 DSH 的含义 |
|---|---|---|
| 普通标签点关闭，随后取消；或选择保存但保存失败 | `on_close_pre` 在检查修改状态之前；普通关闭会检查其 `False` 返回值。保存对话框取消或保存失败，标签不进入销毁路径。[关闭判定](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_tab_proc.inc#L369-L434) | 不回填、不解除绑定。不能在 pre 回调发完成。 |
| 未修改就关；选择保存后关；选择不保存后关 | 三者都可走到 `on_close`。普通非固定标签选「不保存」会跳过写盘，但仍允许关闭；事件没有携带按钮选择。文档中的「after modified file was saved」不是成功保存的保证。[对话框分支](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_tab_proc.inc#L408-L434) · [析构回调](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/form_frame.pas#L2517-L2523) | 建议把「不保存」当放弃本轮未保存修改：用初始文本或最近一次成功保存的快照，不把残留缓冲区悄悄提交。若产品要的是「关闭即交回屏幕文字」，则显式说明它与磁盘保存无关，并在 `on_close` 读取 `ed_self.get_text_all()`；默认换行归一为 LF。[取文本选项](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L2393-L2399) |
| 保存 / 另存为，但标签还开着 | 同一编辑器成功保存后先更新文件名，后触发 `on_save`；`on_save_naming` 只为未命名标签提供建议名。[保存实现](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/form_frame.pas#L3419-L3449) · [事件签名](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L30-L35) | 不解除绑定。可在 `on_save` 更新受管标签的文本快照；不按标题或关闭时路径查会话，不去删除用户另存的目标文件。 |
| 正常整窗退出；或在退出对话框取消 | 先 `on_exit_pre`（可否决），再逐标签 `on_close_pre`（此路径不检查逐标签返回值），随后才决定能否退出；会话自动保存等设置会影响是否询问。确定退出后，主窗显式逐编辑器派发 `on_close`，最后才发 `on_exit`；`on_exit` 仅给已加载插件，且不带编辑器。[退出判定](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain.pas#L3682-L3715) · [最终派发](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain.pas#L3337-L3364) | 正常退出可按各自请求分别收尾，不重复回填；取消退出不得批量提交。进程崩溃、强杀没有正常回调保证，保留待恢复草稿，不伪造完成。 |

`on_close` 表示编辑器结束，不证明用户亲自点了 ×：加载另一份 CudaText 会话也可能关闭现有标签；上游为此提供了更早的会话切换状态。一个 UI 标签有两个不联动编辑器时，关闭还可能产生两次通知。最小支持范围定为「每份普通文本草稿一个非配对标签」；只认仍在等待的请求，一次结算，忽略其他编辑器。[会话加载](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_loadsave.inc#L641-L669) · [双编辑器派发](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/form_frame.pas#L2517-L2523)

## 建议的最小通信协议（设计推论，未实现）

1. **绑定。** DSH 保存「不可预测的一次性请求号 → 原会话、原草稿版本」，在当前用户私有目录创建唯一文件。最简方式是正常打开文件，由插件在 `on_open` 验证受管请求并记录 `PROP_TAB_ID → 请求号`；标签移动或另存为不再依赖路径。`PROP_TAB_ID` 是 UI 标签标识，不是 DSH 会话号，且可随 CudaText 会话恢复，不能单独当授权凭据。[打开事件](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L24-L32) · [标签 ID](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L2733-L2735)
2. **可选显式投递。** 官方 `-p=cuda_module#请求号` 会调用指定插件的 `on_cli`，Windows 复用时也经过同一参数处理。让插件按号查受管请求、打开并确认绑定；不要把正文、含 `#` 的路径或焦点标签当作协议。`-c=` 是对当前活动标签运行命令，不是按文件关闭的返回通道。[参数拆分](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_commandline.inc#L173-L185) · [插件调用](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain.pas#L4055-L4069) · [参数适用范围](https://github.com/Alexey-T/CudaText/blob/1.241.1.0/wiki/CudaText.md#L194-L197)
3. **回执。** 优先用同一私有目录：插件写出已绑定状态；收到 `on_close` 后，把结果与请求号写完再在同目录原子改名为完成记录。DSH 等的是这份记录，不是原草稿文件的变动。只接受本轮待处理请求；校验内容大小、归属和草稿版本，重复通知忽略，原会话已有新输入则提示冲突。若另有常驻本地服务，可用带认证的回环 IPC 或限当前用户的命名管道传同一消息；两者均是自建返回协议，**不是 CudaText CLI 提供的回调**。插件未加载、超时或崩溃时保留文件并提供手动取回。

## 验证边界

- **本机只读证据：** Windows 安装包的[随附历史](<C:/Users/A0203.A0/Programs/cudatext/readme/history.txt#L6>)首项是 `1.237.3`，[可执行文件](<C:/Users/A0203.A0/Programs/cudatext/cudatext.exe>)内嵌 `1.237.3.0`，但 PE 的 `FileVersion` 是 `1.236.0.0`。因此以[上游 1.237.3.0](https://github.com/Alexey-T/CudaText/tree/1.237.3.0)为主要源码基线，并交叉核对 [1.241.1.0 帮助](https://github.com/Alexey-T/CudaText/blob/1.241.1.0/wiki/CudaText.md#L165-L197)及[退出实现](https://github.com/Alexey-T/CudaText/blob/1.241.1.0/app/formmain.pas#L3392-L3412)。未声称本机程序与上游构建逐字节一致。
- **不是端到端验收：** 已先查 Context7，再逐项对照上游；未启动 GUI、修改用户配置或安装插件。落地时优先验收 A/B 两标签逆序关闭（包括非焦点标签）、保存不关、取消、放弃修改、另存后再改、整窗退出/取消、强杀恢复，以及 DSH 切换会话或草稿已被继续编辑的情况。
