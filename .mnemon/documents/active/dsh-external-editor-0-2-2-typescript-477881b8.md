---
id: "477881b8-af8f-40e9-abd1-66fd45ddd465"
title: "dsh-external-editor 0.2.2：TypeScript 源码与双入口发布验收"
description: "说明为何 Host 与客户端必须分开验证，以及如何从干净源码检查实际 TGZ 而不误判为真机往返通过。"
status: "active"
created_at: "2026-12-09T11:09:16.181Z"
updated_at: "2026-12-09T11:09:16.181Z"
content_hash: "c517f22de07709492c8980c619ff1fca80f8dd531f8ca3c9bd66ca20af065015"
source_paths:
  - "README.md"
  - "package.json"
  - "tsconfig.json"
  - "src/client.ts"
  - "src/protocol.d.ts"
  - "src/index.ts"
  - "src/editor.ts"
  - "editor.test.mjs"
  - "client.test.mjs"
session_ids:
  - "mnemon-review-v1-6059ae8e-ef26-4137-beb9-583a3a3792a1"
memory_body_ids:
  []
---

**装载契约。** 维护 [`src/index.ts`](<src/index.ts>)、[`src/editor.ts`](<src/editor.ts>) 和 [`src/client.ts`](<src/client.ts>)；根目录同名 JS 由 `npm run build` 生成，不提交。Node.js 要求仍是 `>=22`；安装发布包不需要 TypeScript。Host 入口按 ESM 导入，Desktop 客户端却以经典脚本执行，通过 `window.__ModuleLoader__.load` 注册 `dsh-external-editor`。因此两端不能只做同一种 `import` 测试。客户端用类型位置的 `import(...)` 引用共享回执与 SDK 类型，不引入运行时模块导入；Host 与客户端对 Cordis 的 `sessions` 声明不同，客户端显式选用控制器的 `ISessions`（[客户端:1–12](<src/client.ts#L1-L12>)）。

**发布检查顺序。**
1. 从没有旧根目录 JS 的源码副本开始，执行 `npm run typecheck`、`npm test`。`pretest` 先编译，让原有 [Host 测试](<editor.test.mjs>) 和 [客户端测试](<client.test.mjs>) 针对生成物运行。0.2.2 的 3 项 Host、4 项客户端测试均通过，覆盖空文本回填、会话隔离、丢失确认和结构化草稿保护等行为。
2. 执行 `npm pack`（`prepack` 重新编译）。该版 TGZ 应只有六项：`package.json`、`README.md`、`cordis.patch.yml`、`index.js`、`editor.js`、`client.js`。在独立目录只装 TGZ 与生产依赖，分别确认 Host 可导入、客户端在经典脚本环境能注册。此次两项均已验证；在源码树运行测试不能替代这一步。
3. **真机是单独的验收门槛。** 上述结果不证明 Desktop + CudaText 整窗关闭后能回填原会话。该版交接时尚未做真机回填验收；若从源码运行 [`native-acceptance.py`](<native-acceptance.py>)，先构建 JS。

相关文档：`fc6312b2-5fba-41dd-bea9-7b0639b6a7b5`（草稿往返目标与客户端插槽）。
