# DSH 外部草稿编辑器 · Windows Desktop

**只需 DSH 插件，不要往 CudaText 安装任何东西。** 旧版 0.1.0 的 TGZ 和桥接 ZIP 已撤回，不要使用。0.2.1 修复了 Desktop 转发请求时移除 `Origin` 导致按钮一直显示“重新连接”的误判。此版面向 CudaText 1.237.3.0；尚未通过真实 Desktop + CudaText 窗口的端到端验收。

## 安装候选版

在 **DSH Desktop → 插件管理 → 安装** 中选择本机的 `dsh-external-editor-0.2.2.tgz`（如界面要求文本，填写包的绝对路径），启用后刷新 DSH 页面。无需配置 `VISUAL`，也没有第二个包需要安装。

## 用法

1. 在原对话输入框按 **Ctrl+G**，或点击 **外部编辑**。每个对话最多开一个独立 CudaText 窗口；其余对话仍可输入。
2. 草稿标签以打开时的对话标题命名，例如 `周会记录.md`；没有标题时用 `未命名对话.md`。同名对话各用独立目录，不会互相覆盖。在这个标签里写。完成时**直接关闭整扇窗口，不用按 Ctrl+S**。不要先关草稿标签，不要另存为、切换编辑器会话或在这扇窗口编辑其他文件。
3. 回到原对话查看草稿。回填不会发送；如果原草稿在别处被改过，或页面刷新后无法确认是同一稿，插件不会自动覆盖。可以复制结果或明确选择替换。

## 如何区分未保存和已保存

每扇窗口用独立的临时设置目录，不更改个人配置。DSH 依靠 CudaText 原生的退出会话，不依靠插件，也不把 `VISUAL` 或进程退出本身当作草稿回执。未保存的改动取自本轮会话里草稿标签的 `text`，空字符串也是结果。先保存、再修改时，仍以未保存正文为准。CudaText 在会话里把这份正文的换行统一为 LF；行和末尾换行保留，但不保证还原混合的 CRLF/LF 字节。从未改过或已保存且没有后续修改的草稿，仅在退出记录明确标为未修改且编码为 UTF-8（可带 BOM）时读回本轮草稿文件。缺少可信的关闭记录，不拿旧磁盘文件冒充屏幕文字。

**专窗只用于草稿。** CudaText 的原生退出保存是针对整扇窗口的，不会单独给其他脏标签保留普通保存提示。额外标签、关闭或另存草稿以及会话不完整，均不应靠猜测选择正文；遇错请保留提示中的临时目录，先恢复所需内容。进程崩溃、强杀或 Host 重启，不保证能找回尚未写入会话的改动。临时目录是本机明文。

只处理不超过 1 MiB 的 Unicode 纯文本。手打的 `@路径` 是普通文字；附件或引用卡不会被展开、删除或发送。默认查找 `%USERPROFILE%\Programs\cudatext\cudatext.exe`，也可将 DSH 插件的 `executable` 设为受信任 CudaText 的本机绝对路径，不附命令行参数。仅支持本机 Desktop 回环连接。

## 开发记录

[0.2.2 实现补录（#1）](https://github.com/leorocku/dsh-external-editor/issues/1) 记录已实现并经离线测试的范围。两条架构决策分别说明[为什么要关闭整扇窗口](docs/adr/0001-native-window-receipt.md)，以及[为什么关窗后有时仍需手动确认回填](docs/adr/0002-confirm-origin-before-refill.md)。

## 构建与验证

从源码开发（Node.js 22 或更新版本）：

```sh
npm ci
npm test        # 先编译，再对生成的 JS 执行 Host 和客户端离线测试
npm pack        # 重新编译并生成 Desktop 可安装的 TGZ
```

生产源码在 `src/`。从源码目录直接加载插件或运行 `native-acceptance.py` 前，先执行 `npm run build`；根目录的三个 JS 是生成物，不提交。仅检查类型用 `npm run typecheck`。安装 TGZ 不需要 TypeScript。

发布前需在干净目录安装刚打出的 TGZ，验证包根 Host 入口可导入、`./client` 可在模拟加载器中注册。桌面实测应至少覆盖：不保存直接关窗、保存后再改并关窗、删空后关窗，以及两个会话逆序关窗。每次都检查原输入框全文及消息数；进程退出码或模拟测试并不能代替这一步。

源码依据：[原生会话读写](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain_loadsave.inc)、[整窗关闭处理](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/app/formmain.pas#L3681-L3715)。
