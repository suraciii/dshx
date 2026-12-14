# Command reminders

`@dshx/command-reminders` — 给 shell 命令配提醒规则：命令命中且（默认）成功后，在工具结果之后向 agent 注入一段提醒。没有规则时插件不生效。

支持的 DSH 版本：`>=0.2.2-rc.5 <0.4.0`（见 [兼容策略](../../docs/compatibility.md)）。

在 **Plugins → 命令提醒** 里添加规则：命令模式用 glob（`*`、`?`，按 `&&`/`;`/换行分段后从段首匹配），提醒内容支持 `{{command}}`、`{{url}}`、`{{exit}}`，编辑时实时预览模型会看到的内容。

规则保存在 `$DSH_HOME/command-reminders/settings.json`，TUI / headless 可以直接编辑，保存即生效。

## 安装

```sh
dsh plugin --profile web add --save-exact "$PWD/plugins/command-reminders"
```

装好后重启 `dsh web`，在 **Plugins** 页确认 bundle 已启用。详见 [docs/DETAIL.md](docs/DETAIL.md)。
