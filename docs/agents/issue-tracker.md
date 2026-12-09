# Issue tracker: GitHub

工单和规格存放在 `leorocku/dsh-external-editor` 的 GitHub Issues。使用 `gh`；首次创建工单前，用 `gh repo view --json nameWithOwner` 核对目标仓库。

- 发布规格或任务：用 `gh issue create` 创建工单；读取工单：用 `gh issue view <编号> --json number,title,body,labels,comments`。
- 分诊：用 `gh issue list` 按状态或标签筛选，用 `gh issue edit` 更新标签。关闭前先用 `gh issue comment` 记录理由，再用 `gh issue close` 关闭。
- 拆分任务时使用原生子工单；不支持时，在子工单正文首行写 `Part of #<父工单编号>`。
- 标记阻塞时使用原生依赖；不支持时，在正文首行写 `Blocked by: #<编号>`。所有阻塞工单关闭后才可开始。

**PRs as a request surface: no.**
