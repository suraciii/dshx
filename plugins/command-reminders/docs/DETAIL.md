# Command reminders

命令命中规则后，在工具结果之后向 agent 注入一段提醒。**没有任何规则时什么都不做**。

## 用法

**Plugins → 命令提醒 → 添加规则**：

1. **命令匹配**：glob，`*` 任意长度、`?` 单个字符。命令按 `&&`、`||`、`;`、换行分段，**从每段开头匹配**：`gh pr create*` 能命中 `git push && gh pr create --fill`，不会命中只是提到它的文字。想匹配任意位置就写 `*gh pr create*`。
2. **提醒内容**：模型会看到的话，支持变量。默认只在命令成功时提醒，可以关掉。

多条规则从上到下匹配，第一条生效。

## 变量

| 变量 | 值 |
|---|---|
| `{{command}}` | 命令首行 |
| `{{url}}` | 输出里第一个链接，没有则为空 |
| `{{exit}}` | 退出码；失败时为 `error`、`signal`、`timeout`、`stopped`、`sandbox` 或 `unknown` |

## 注意

- 只看命令参数，不看输出内容；`gh pr edit`、`gh pr merge` 成功后不打印链接，`{{url}}` 会是空的。
- 后台命令还没跑完，默认不算成功，不会提醒。
- 规则存在 `$DSH_HOME/command-reminders/settings.json`，TUI / headless 可以直接编辑；保存即生效，不需要重启。
