# omp 怎样知道对话草稿编辑完了？

**omp 等的是编辑器命令退出，不是窗口关闭。** [oh-my-pi v19.4.10（`ef465a62`）](https://github.com/can1357/oh-my-pi/commit/ef465a626f142ab7c31f812dae4a510193e31a6c) 的 `Ctrl+G` 把当前对话草稿交给外部编辑器；命令成功退出后才读文件，回填但不发送。以下是该版本的源码核查，不是 Windows 编辑器实测。

| 环节 | 源码中的行为 |
| --- | --- |
| 发起 | [默认绑定 `Ctrl+G`][key]；[按键分派][dispatch]在扩展对话框未获焦时调用 `openExternalEditor()`。[输入控制器][input]取 `composer.expandedText()`，在 `suspend` 中打开后缀为 `.omp.md` 的临时文件。[界面挂起实现][suspend]把终端交给外部命令，等待调用返回。 |
| 选编辑器 | [命令选择][select]依次取去除首尾空白后的 `VISUAL`、`EDITOR`；均为空时，Windows 用 `notepad`，其余平台不选编辑器，由[输入控制器][input]提示配置。这里没有查询 Windows 的文件关联。 |
| 等待 | [启动参数][argv]在 Windows 上用 `cmd.exe /d /s /c`，在其他平台用 `sh -c`；把临时文件路径传给配置的命令，**不自动加 `--wait`**。[进程启动与等待][wait]继承终端的标准输入输出和错误输出，返回 `child.exited`；不监听窗口、标签或文件保存。 |
| 回填 | [临时文件处理][file]先写入草稿，等退出码为 `0` 才读取一次磁盘正文；默认移除一个末尾 `\n`，非零返回 `null`，最后尝试删除临时文件。[输入控制器][input]仅对非 `null` 结果执行 `composer.setText(result)`：空字符串会清空草稿；非零退出不会回填，抛错则提示。 |

**对本项目的意义：** 如果 GUI 启动器把文件交给已有窗口就以 `0` 退出，按上述代码，omp 此时就会读文件并尝试删除它，即使用户还在编辑。只有配置的命令本身等到本轮外部编辑窗口关闭才退出，进程退出才可代作关闭信号；保存但不退出，不会触发 omp 回填。[ADR 0003《定规则》](../adr/0003-set-the-rules.md) 要求每次实际保存都同步，正常关窗时再读一次草稿文件，已取代 [ADR 0001](../adr/0001-native-window-receipt.md) 的仅关窗取回规则。因此可借鉴 omp 的“回填不发送”，不能拿它的退出码代替本项目的关闭确认，也不能省略 [ADR 0002](../adr/0002-confirm-origin-before-refill.md) 对原对话和草稿版本的校验。

[key]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/config/keybindings/app-keybindings.ts#L163-L166
[dispatch]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/modes/controllers/input-controller.ts#L942-L946
[input]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/modes/controllers/input-controller.ts#L3932-L3948
[suspend]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/modes/interactive-mode.ts#L6843-L6856
[select]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/utils/external-editor.ts#L20-L25
[argv]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/utils/external-editor.ts#L41-L53
[wait]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/utils/external-editor.ts#L96-L107
[file]: https://github.com/can1357/oh-my-pi/blob/ef465a626f142ab7c31f812dae4a510193e31a6c/packages/coding-agent/src/utils/external-editor.ts#L61-L87
