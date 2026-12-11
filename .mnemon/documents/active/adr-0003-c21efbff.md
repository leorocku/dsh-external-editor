---
id: "c21efbff-5d49-4e86-a2fa-cad76e94a574"
title: "ADR 0003 补充：每次保存都同步，关窗信号不是前提"
description: "澄清连续保存、自动保存、可靠关窗与无法检测关闭时的草稿验收条件。"
status: "active"
created_at: "2026-12-10T22:00:00.175Z"
updated_at: "2026-12-10T22:00:00.175Z"
content_hash: "7412639443849cb622045f3d0bcae2102db802971c470175b1fdae8b8e8ba46f"
source_paths:
  - "docs/adr/0003-return-draft-on-save.md"
  - "docs/adr/0002-confirm-origin-before-refill.md"
session_ids:
  - "mnemon-review-v1-f317cc19-e357-488c-ad5f-6227a08c5da6"
memory_body_ids:
  []
---

**已决定，尚未实现。** 前一记录 `e523eb9a-2ce9-490c-ace5-604721ed0568` 留下的保存语义现已明确：CudaText 和 Windows 的 `.txt` 默认应用都按本轮草稿文件的实际保存取回全文。Ctrl+S、菜单保存、自动保存同样处理；第一次保存不结束同步。

**验收例：** 保存 A，再自动保存 B，原对话应依次收到 A、B，不自动发送。若能可靠检测本轮草稿关闭，再读一次文件；正文仍是 B 就不重复改写输入框。若无法检测关闭，DSH 仍保留 B，不要求用户返回确认。未保存的缓冲区文字不是结果。

不采用“仅关闭时同步”：默认应用可能复用已有窗口，启动器退出不能证明草稿标签已关闭。取回仍须遵守 [ADR 0002](<docs/adr/0002-confirm-origin-before-refill.md>) 的原对话和版本校验。**未决：** 用户在 DSH 改写、发送或重新发起外编时，是否终止旧文件的后续同步；这只是建议，尚未确认。
