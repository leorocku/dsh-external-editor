# DSH 外部草稿编辑器 · Windows Desktop

**0.4.2 候选版，尚未通过完整 Desktop 验收。** 与 0.3.x 不同：必须把修改保存到指定文件才会回填。直接关窗可能没有提示，未保存的修改可能丢失。只需 DSH 插件，无需给外部编辑器装配套插件。

## 用法

1. 在原对话输入框按 **Ctrl+G**（Windows Desktop）或点击 **外部编辑**。每轮打开一个独立外部编辑器窗口（默认 CudaText，可在插件配置切到 Sublime Text），使用原会话工作目录、个人设置和插件。一个对话只能开一扇窗，其他对话不受影响。
2. 只编辑原草稿标签，按 **Ctrl+S** 保存。每次保存都以文件全文更新原对话，不发送。自动保存等效；清空保存有效；快速保存可合并。不要另存为、切换会话或打开其他文件。
3. **关闭整扇专窗**后才解除锁定。保存 `AB` 后追加 `C`，若关窗没有再保存，结果仍是 `AB`。从未保存则保留原稿。关闭标签或取消关窗都不等于窗口已关闭。

文件名用启动时本地时间，例如 `周会记录_261228_143526.md`，无标题用 `未命名_261228_143526.md`。同秒同名也有各自的临时目录，保存不改名。插件不管理窗口大小或位置，不读退出会话补稿。

## 回填保护

- 原输入卡片外编期间只读，显示当前草稿，禁止发送和拖入附件。宿主的待处理交互优先显示。切走后若原输入框已卸载，返回时再核对最新结果，不写入其他对话。
- 原稿或版本发生变化、刷新后无法核对来源时，不自动覆盖。关窗后在原输入框上方查看 **外部草稿未自动回填**。**复制**保留卡片；**保留当前输入内容**确认后丢弃外部结果；**使用外部草稿**确认后替换，不发送。处理前仍可编辑、发送和切换，不能在该对话再次外编。
- 读取失败会重试；关窗后仍失败或编辑器异常退出，保留已回填内容（没有则保留原稿），按提示在系统临时目录找回磁盘稿。草稿是本机明文。Host 重启后不能保证恢复跟踪，请先结束外编再重启。

## 验证范围

仅限本机 Windows、关闭远程访问的 Desktop 或同源回环页面。外部编辑器默认是 CudaText；在插件配置页的 `editor` 选择 `cudatext` 或 `sublime`，并可在 `cudatextExecutable`、`sublimeExecutable` 分别填写 `cudatext.exe`、`sublime_text.exe` 的本机绝对路径（不附带参数）。旧 `executable` 字段不再读取，请迁移到 `cudatextExecutable`。路径留空时按该编辑器的 Windows 注册表、`PATH` 和常见安装目录自动查找，多个候选按查找顺序取第一个；每个编辑器各缓存一份查到的路径，路径失效后下次打开重新查找。需可用的 Windows PowerShell；不使用系统默认应用兜底。无法绑定独立窗口时检查启动权限和草稿标签，关闭残留专窗后再试。

**当前开发与验收基线：CudaText 1.237.3（Windows）。** 安装这个版本可以保证得到当前开发环境下的支持。其他版本未逐一验证，但插件不做版本或二进制指纹拦截，不安装该版本也不代表不被支持；遇到问题时可回退到基线版本或自行判断是否继续使用。Sublime Text 3 build 3211 已实测独立窗口打开、按窗口销毁判断关闭以及 Host 侧打开/回填/关窗流程；Sublime Text 内的实际保存、DSH 端到端验收和 Sublime Text 4 尚未完成，详见[准入记录](docs/research/sublime-admission.md)。

只处理不超过 1 MiB 的 UTF-8 纯文本。保留原始编码，不要切换到其他编码。手打 `@路径` 是普通文字；附件、引用卡、结构化命令不导出。CudaText 的启动参数 `-n -nsl -nss -nh` 不等于完全禁用编辑器自身的历史写入；Sublime Text 使用 `-n` 开新窗口并按窗口句柄判断关窗，不等待常驻编辑器进程退出。个人配置变化、第三方插件和非默认会话可能改变行为。

## 开发与验收

Node.js 22 或更新版本：

```sh
npm ci
npm test
npm run typecheck
node native-acceptance.mjs clean
npm pack --pack-destination local-release
```

`npm test` 先编译再运行 Host 和客户端离线测试。生成的 JS 不提交。原生脚本在 Windows 上使用真实 Host 与个人 CudaText 环境，仅操作以 `Gate-` 开头的专窗，按控制台指引手工编辑、关闭；可将 `clean` 换为 `unsaved`、`saved`、`continuous`。脚本不操作 DSH 输入框。打包前创建 `local-release/`，新功能递增次版本、修复递增补丁版本，不覆盖历史包。发布前须验证干净安装及 [Issue #4](https://github.com/leorocku/dsh-external-editor/issues/4) 的 AC01–AC13。

依据：[原稿保护](docs/adr/0002-confirm-origin-before-refill.md) · [通用规则](docs/adr/0003-set-the-rules.md) · [路径缓存](docs/adr/0005-cache-editor-lookup.md) · [CudaText 准入与验收记录](docs/research/cudatext-admission.md) · [Sublime Text 准入记录](docs/research/sublime-admission.md)。
