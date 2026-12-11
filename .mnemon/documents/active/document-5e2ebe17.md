---
id: "5e2ebe17-630e-4e27-9c2d-08a04bdd64f6"
title: "外编期间锁定输入卡片：蒙版的定位、让位与清理"
description: "说明为何不再替换 composer 插槽、蒙版如何跟随原卡片，以及离线测试之外的桌面验收项。"
status: "active"
created_at: "2026-12-09T13:50:17.390Z"
updated_at: "2026-12-09T13:50:17.390Z"
content_hash: "626f77711768606feebfc1feb4344c3690c5693a4c0112b77e7fbe4e2a154cfe"
source_paths:
  - "src/client.ts"
  - "client.test.mjs"
session_ids:
  - "mnemon-review-v1-5b873173-cb53-489a-bde7-92a0bd1330a1"
memory_body_ids:
  []
---

**保留原输入框，只禁用交互。** 接管 `conversation.composer` 会替换本来要让用户看见的输入框。现在由 `conversation.input.right` 中的按钮向上找到本卡片 `[data-composer-card]`。在 [客户端](<src/client.ts>) 的 `coverComposer` 中，卡片设为 `inert`；状态提示作为卡片的兄弟元素插入，而不是放进同样会被禁用的子树。每次覆盖使用唯一 CSS 锚点，让蒙版四边跟随卡片尺寸，也避免两个对话同时外编时定位串线。蒙版沿用卡片圆角，黑底 70% 不透明，白字居中、可换行，拦截拖放；提示用户只编辑当前草稿，完成后直接关整窗，无需保存。

**蒙版不是编辑回执。** 显示条件是本会话正在外编、没有 `pendingInteraction` 且卡片已挂载。待处理交互出现时先撤罩，不把让位当作外编结束；交互消失而编辑仍在进行时重新盖上。退出覆盖或卸载时移除蒙版，恢复卡片原先的 `inert` 和 `anchor-name`。回填仍按原会话和版本校验，不因解锁而写入或发送；见 `9536bc02-4786-46b7-bd45-8bb7e9d6cfd0`。

**验收界线。** [客户端测试](<client.test.mjs>) 用模拟卡片检查会话隔离、唯一锚点、拖放拦截、待处理交互让位、卸载和错误清理；类型检查和全部七项离线测试通过。模拟 DOM 不验证布局。此次改动尚未部署到 Desktop；实机应检查窄窗换行和卡片变高时的四边对齐，并确认历史仍能滚动、其他会话仍可输入。
