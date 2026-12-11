---
id: "e523eb9a-2ce9-490c-ace5-604721ed0568"
title: "ADR 0003：找不到 CudaText 时使用 .txt 默认应用，统一保存取回"
description: "区分已确认的编辑体验、旧版关窗契约和仍待确认的保存语义。"
status: "active"
created_at: "2026-12-10T21:49:08.356Z"
updated_at: "2026-12-10T21:49:08.356Z"
content_hash: "f3324a06dd379aa3b7e542bd700b736c3dbb63243b394469d5e4f8733a1fd5e3"
source_paths:
  - "docs/adr/0003-return-draft-on-save.md"
  - "GLOSSARY.md"
  - "docs/adr/0001-native-window-receipt.md"
  - "docs/adr/0002-confirm-origin-before-refill.md"
  - "src/editor.ts"
session_ids:
  - "mnemon-review-v1-f0f85373-5916-474c-98ea-01a3715357e1"
memory_body_ids:
  []
---

**已确认的设计，尚未实现。** 优先使用 CudaText；找不到时直接用 Windows 关联的 `.txt` 应用打开草稿，不单为缺少 CudaText 报错。两条路径都在编辑器中按 Ctrl+S 取回草稿，不需要关窗，也不需要回 DSH 再点按钮。回填不是发送。

**取舍：** 任意默认应用没有统一的标签关闭通知或未保存缓冲区读取方式。为了让用户不必记住两套操作，CudaText 也改用保存取回，不再以 ADR 0001 的关窗取回未保存正文作为目标体验。旧实现的启动参数和退出记录解析都针对 CudaText，仅换可执行文件路径不足以支持其他编辑器。改变的是取回时机，不是结果归属；自动回填仍须遵守 ADR 0002 的原对话与版本校验。

**未决边界：** 首次保存是否结束本轮、后续保存能否再影响输入框，以及菜单保存、自动保存和原文未改未写盘时如何处理，均未确认。不要把文件写入直接等同于用户按键。

依据：`docs/adr/0003-return-draft-on-save.md`、`GLOSSARY.md`。历史对照：`1fc5b732-8335-4fdf-9988-8b9a85b95696`（首版保存不回填）、`33f39d31-630e-4df8-8877-0b299b94a6a9`（旧版关窗取文验收）。
