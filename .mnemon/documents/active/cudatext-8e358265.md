---
id: "8e358265-24dc-4ca2-bed9-b498435191e9"
title: "CudaText 关窗回填实现交接：区分缓冲区快照与完成回执"
description: "记录桥接插件何时取可见全文、何时允许 DSH 消费，以及模拟测试与真实窗口验收的边界。"
status: "active"
created_at: "2026-12-08T15:05:27.080Z"
updated_at: "2026-12-08T15:05:27.080Z"
content_hash: "c499715dec53bf5adbc7429dfcded12fab8954be458f0be30f0221582874ab52"
source_paths:
  - "cuda/cuda_dsh_bridge/__init__.py"
  - "cuda/cuda_dsh_bridge/install.inf"
  - "cuda/test_bridge.py"
  - "index.js"
  - "editor.js"
  - "editor.test.mjs"
session_ids:
  - "mnemon-review-v1-4ec64fd7-43c1-48fa-b2a1-bf8942ff9b30"
memory_body_ids:
  []
---

**回填依据是 `result.txt`，不是原草稿，也不是 `result.pending`。** 这是对验收修订 `f4cb95b2-f3ba-4f8c-a6bc-f734884c91e0` 的桥接实现：缓冲区必须在编辑器还能读取它时取出，但取得文本不代表用户已确认关窗。

| CudaText 事件 | [桥接代码](<cuda/cuda_dsh_bridge/__init__.py#L8-L46>)的动作 |
|---|---|
| `on_open` | 仅绑定 `DSH_CUDA_DRAFT` 指定的绝对路径 `draft.md`，记录该编辑器句柄。同一句柄打开别的文件时解除绑定。 |
| `on_close_pre` | 对路径和句柄均匹配的草稿读取 `get_text_all(ends=True)`，以 UTF-8 写临时文件，再替换 `result.pending`；写完才清除该草稿的修改标记。其他标签仍可能取消关窗，此时不能回填。 |
| `on_close` | 对绑定句柄再次读取全文，覆盖暂存快照并标记草稿已关闭；避免交还取消关窗前的旧内容。 |
| `on_exit` | 仅在草稿已关闭时，把 `result.pending` 改名为 `result.txt`。只关标签而窗口继续运行，不发布完成回执。 |

**主机边界。** [插件入口](<index.js#L10-L18>)按传入的会话 ID 获取工作目录，通过 `POST /api/external-editor` 分派操作。DSH 的精确路由先检查 owner 身份；[主机测试](<editor.test.mjs>)还验证操作合法也必须匹配回环 origin。取回时只接受原会话的缓冲区结果：零字节结果是有效空稿，不能退回到旧文件。

**验证边界。** 主机测试通过，桥接事件由[模拟测试](<cuda/test_bridge.py>)覆盖；这不能证明真实 CudaText 对话框的事件顺序或 DSH 输入框已接通。端到端验收应打开 A、B 两个会话，B 输入唯一标记后不保存，先关 B，确认仅 B 得到标记且不发送；再分别检查删成空稿，以及取消关窗、继续输入后返回的是最新全文。
