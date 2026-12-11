---
id: "fc6312b2-5fba-41dd-bea9-7b0639b6a7b5"
title: "DSH Desktop 外部编辑器：草稿往返与输入框插件接入点"
description: "已确认的 CudaText 首适配范围、实机验证的客户端插槽，以及尚未定案的交互。"
status: "active"
created_at: "2026-12-08T13:53:17.341Z"
updated_at: "2026-12-08T13:53:17.341Z"
content_hash: "8980a44ee4569c796bd71ec95281b5e053141b2fedd3a49bf17b23a2d46d7667"
source_paths:
  []
session_ids:
  - "mnemon-review-v1-722a7c62-3317-4150-9d57-c5eb094f0add"
memory_body_ids:
  []
---

**目标行为。** 在 Windows 的 DSH Desktop（Electron）里，将当前聊天草稿交给可配置的外部编辑器；首个适配对象是 CudaText。用户在编辑器里保存并关窗后，文本回填原会话的输入框，不自动发送。需求来源：[OMP 更好的 Editor 推荐 CudaText](<obsidian://open?vault=note_it&file=AI%2FOMP%2FOMP%20%E6%9B%B4%E5%A5%BD%E7%9A%84%20Editor%20%E6%8E%A8%E8%8D%90%20CudaText>)；借鉴的是往返体验，不是 OMP 的插件接口。

**已验证的客户端接入点。** 实机 `client/Slots.listSubTree` 显示 `conversation.input.right` 是会话级列表插槽，位于发送按钮前，提供 `sessionId`、`useInput` 和 `inputActions`。现有 `skill-picker` 占用 order 100；外部编辑按钮使用自己的 id 即可并排，不必替换输入框或改 Electron 安装包。已安装的 [`dsh-skill-picker` 客户端:1400–1409](<C:/Users/A0203.A0/.dsh/profiles/desktop/node_modules/dsh-skill-picker/src/client/index.jsx#L1400-L1409>) 示范了插槽注册和清理；[同文件:708–723](<C:/Users/A0203.A0/.dsh/profiles/desktop/node_modules/dsh-skill-picker/src/client/index.jsx#L708-L723>) 示范在渲染时用 `useInput` 更新草稿引用，避免点击回调捕获旧稿。

**尚未定案。** 输入框聚焦时用 Ctrl+G、同时显示按钮，以及双端均有修改时保留 DSH 现稿并允许复制外部稿，都是提议，不是已确认的要求。客户端插槽检查只验证了入口；没有验证草稿写回方法、编辑器关窗检测或完整往返。
