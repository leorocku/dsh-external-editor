---
id: "02398f3d-9476-49e0-8544-d080e1bc9357"
title: "dsh-external-editor 0.2.2：按 Host 位置判断浏览器与跨平台兼容性"
description: "区分本机网页、远程访问与非 Windows Host，并说明更换编辑器时的草稿回填边界。"
status: "active"
created_at: "2026-12-10T17:26:17.359Z"
updated_at: "2026-12-10T17:26:17.359Z"
content_hash: "17c993616fb97d09f7651bd97a8417357c858da29d09b1906074ed8f7c5a2f1b"
source_paths:
  - "dsh-external-editor-0.2.2.tgz"
session_ids:
  - "mnemon-review-v1-b760ce8b-b423-4bfa-8fbf-913564d63a0a"
memory_body_ids:
  []
---

**判断依据是运行 DSH Host 的机器，不是页面是否在 Electron 中。** 客户端提交草稿，Host 启动编辑器并取回结果。以下仅针对 [0.2.2 安装包](<dsh-external-editor-0.2.2.tgz>) 的静态代码审查，不是跨平台实测，也不代表后续版本。

| 场景 | 代码支持边界 |
|---|---|
| 本机 Windows Desktop | 有专用请求分支；工作目录及编辑器均需带盘符的本机路径，不接受 UNC 路径。|
| 普通浏览器访问本机 Windows DSH | 有网页请求分支。需关闭远程访问、绑定回环地址，浏览器使用的协议、主机名和端口须与 Host 报告的地址一致。使用「外部编辑」按钮；网页端未默认绑定 Desktop 的 `Ctrl+G`。|
| macOS / Linux Host | 启动逻辑要求 `process.platform === 'win32'`、带盘符的工作目录和绝对路径的 `.exe`；换用本机 CudaText 路径或换浏览器均不能解决。|
| 浏览器访问另一台机器上的 DSH | 不支持。接口拒绝远程模式或非回环绑定；地址转发也不会把编辑器进程移到浏览器所在机器。|

**扩展边界：** `executable` 指定 CudaText 的安装位置，不是通用编辑器接口。独立窗口关闭后，插件使用 CudaText 的 `history.json` 与 `default.cuda-session` 取回未保存文字。因此，更换程序时应分别验证“保存后回填”和“不保存直接关窗也回填”；程序能启动不等于后者可用。

**最低成本复验：** 在 Windows 普通浏览器中打开同机 DSH，用按钮启动外编，输入一段原稿没有的文字，不保存，直接关闭整扇 CudaText 窗口。核对新增文字回到原对话输入框且未被发送。相关：`33f39d31-630e-4df8-8877-0b299b94a6a9` 记录后续版本的 Windows 原生取文验收，不能替代此网页分支复验。
