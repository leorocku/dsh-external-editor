---
id: "4452519e-ca87-4f12-ac68-7f79d5ab6aee"
title: "dsh-external-editor 0.3.0：按需检测与失败提示的验收约定"
description: "记录已确认的交互决策，区分需求、静默恢复和实机验收。"
status: "active"
created_at: "2026-12-10T18:24:21.818Z"
updated_at: "2026-12-10T18:24:21.818Z"
content_hash: "d86437ba0bad3a0122a8ef26ef90ba69e12dfdad6c22bef469aa4d50c2455813"
source_paths:
  - "dsh-external-editor/README.md"
session_ids:
  - "mnemon-review-v1-90dd402e-8634-4bd5-ae70-192c4588b5cb"
memory_body_ids:
  []
---

**已确认的需求，不是发布或实测记录。** 最终方案取代了“启动时检测、隐藏按钮并提醒一次”的提议。按钮始终可见；打开页面和切换会话时不提示兼容性问题。页面仍可静默恢复以前的编辑回执，恢复失败不能禁用按钮。

- Windows Desktop 的 `Ctrl+G` 和按钮走同一检查；普通浏览器默认只用按钮。检查通过直接打开 CudaText，不要求二次确认。
- 检查失败，在原会话输入框显示可关闭的原因和处理办法，不锁住输入框，不修改或发送草稿。判断系统以运行 DSH Host 的机器为准，不以浏览器的系统为准。
- 验收时分别制造失败：非 Windows Host 提示平台限制；远程访问、非回环或非同源连接提示改用本机连接；找不到 CudaText 提示修正 `executable`；工作目录无效提示改用存在的本机盘符目录；临时断连只提示恢复连接后重试。每种情况都应保留原稿与入口，不能一律报“系统不支持”。

需求及支持矩阵见[使用说明:9–21](<dsh-external-editor/README.md#L9-L21>)。相关文档：`02398f3d-9476-49e0-8544-d080e1bc9357` 是 0.2.2 的兼容性分析；本约定改变的是入口及诊断方式，不是增加受支持的平台。
