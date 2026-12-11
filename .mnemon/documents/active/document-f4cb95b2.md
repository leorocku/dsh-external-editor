---
id: "f4cb95b2-f3ba-4f8c-a6bc-f734884c91e0"
title: "关窗回填验收修订：以可见全文为准，不以最后保存版本为准"
description: "区分 OMP 已证实的文件往返机制与尚未验证的本机关窗表现；配套插件是否必要仍待对照测试。"
status: "active"
created_at: "2026-12-08T14:37:58.144Z"
updated_at: "2026-12-08T14:37:58.144Z"
content_hash: "8f4737a3d5c5ed6bf71fff4f6b9f8b486f5edabd3d3a121b081d73e126755151"
source_paths:
  []
session_ids:
  - "mnemon-review-v1-035db70d-7157-4d6e-b622-448f9f176c6f"
memory_body_ids:
  []
---

**修订决定。** 用户明确拒绝「选不保存就回填旧稿」：关闭对应窗口时，DSH 应取回草稿当时显示的全文，用户不必记得是否按过 `Ctrl+S`。这取代了 `1fc5b732-8335-4fdf-9988-8b9a85b95696` 中按最后一次落盘版本回填的验收条件；一对话一窗口、仅外编纯文本、只回填原对话且不自动发送不变。取消关闭不是完成。

**OMP 的证据边界。** [外部编辑器源码](https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/utils/external-editor.ts)显示：OMP 写入临时文件，等待编辑器进程正常退出，再读同一文件；没有从退出后的编辑器读取内存缓冲区。未手动保存与未写盘不是一回事。源码不能证明本机直接关窗是否已写盘，独立实例也只解决回填归属，不解决文字取自哪个版本。

**最小对照测试（未执行）。** 在 OMP 发起外编，追加唯一标记，不按 `Ctrl+S`，直接关窗；若有保存询问，选「不保存」。记录是否出现询问，以及原输入框是否包含标记。若带回标记，先用相同启动条件验证 DSH 的文件往返，不据此推断 OMP 能读内存。若没有标记，则单靠退出后读文件不足以满足要求，可再验证 [CudaText 关闭事件](https://github.com/Alexey-T/CudaText/blob/1.237.3.0/wiki/cudatext_api.wiki#L24-L35)能否在确认关闭后取到丢弃前的全文。是否交付配套插件尚未决定。
