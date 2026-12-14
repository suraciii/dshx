# Skills editor

`@dshx/skills-editor` — 在 DSH 左侧栏加一个 **Skills** 面板，浏览、编辑、新建用户技能文件。

支持的 DSH 版本：`>=0.2.2-rc.5 <0.4.0`（见 [兼容策略](../../docs/compatibility.md)）。

## 安装

```sh
dsh plugin --profile web add --save-exact "<仓库路径>/plugins/skills-editor"
```

装完重启 `dsh web` 并刷新页面，左侧栏出现 **Skills** 入口。

## 说明

见 [docs/DETAIL.md](docs/DETAIL.md)。第一版覆盖 `~/.dsh/skills` 和 `~/.agents/skills` 下的技能，不含项目级技能和删除功能。
