---
id: "25db7d48-0fb9-42c5-96ef-2f3c14103be8"
title: "CudaText 窗口位置与大小：跨对话共享四个数，退出记录仍隔离"
description: "解释为何 CudaText 写下了窗口位置却未在下次外编时恢复，以及修复应保留的草稿隔离边界。"
status: "active"
created_at: "2026-12-10T09:47:15.687Z"
updated_at: "2026-12-10T09:47:15.687Z"
content_hash: "f157cdec5885bb8aaa7961ba92fee4097fa4bfa03d4be1a4f94c728114cff22e"
source_paths:
  - "src/editor.ts"
  - "docs/adr/0001-native-window-receipt.md"
session_ids:
  - "mnemon-review-v1-07678a92-42c1-46bb-9fa4-125b922a8cec"
memory_body_ids:
  []
---

**已确认的范围：** 所有 DSH 对话共用最近一次正常关闭的外部编辑窗口的位置和大小，不为每个对话分别记忆。共享的是左、上、宽、高四个数，不是设置目录。本次只定位原因，未改代码或配置，也未验证修复后的恢复效果。

**定位依据。** 本机两轮外编的私有设置目录中，[`history.json`](<file:history.json>) 的 `pos.main` 分别记录了 `100,100,800,600` 和 `1021,367,800,600`。两次尺寸相同而坐标不同，说明 CudaText 已把位置写下。[启动代码](<src/editor.ts#L85-L96>) 通过 `-s=` 指向本轮设置目录，而[目录分配](<src/editor.ts#L119-L133>)每轮使用 `mkdtemp`。因此下次打开时读不到上一轮记录；问题不在按钮坐标。

**修复边界。** 正常关窗后只保留这四个数，供下一轮独立窗口使用。不要复用整个目录或复制原生会话文件：[ADR-0001](<docs/adr/0001-native-window-receipt.md#L3-L5>) 依靠独立退出记录确认未保存正文属于哪一轮。验收时可在对话 A 移动并缩放窗口、正常关闭，再从 B 打开：B 应沿用新位置和尺寸，但不能带入 A 的草稿。

关联文档：`9536bc02-4786-46b7-bd45-8bb7e9d6cfd0`（关窗取文与安全回填的独立确认）。
