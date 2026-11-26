# Skills editor

在左侧栏加一个和 **Plugins** 同级的 **Skills** 面板，用来浏览、编辑、新建用户技能文件。

## 它能做什么

- 列出 `~/.dsh/skills`（`$DSH_HOME/skills`）和 `~/.agents/skills`（`$DSH_AGENTS_HOME/skills`）下可发现的技能：
  - 目录 bundle：`<root>/<name>/SKILL.md`
  - 平铺文件：`<root>/<name>.md`
- 打开一个技能，直接编辑完整的 `SKILL.md` 文本并保存（`Cmd/Ctrl+S` 也可以）。
- 新建技能：填名称、描述、说明，选择一个用户技能目录，生成标准的 frontmatter 和 `SKILL.md`。

## 不包含

- 不列出项目级技能（`<project>/.dsh/skills`、`<project>/.agents/skills`）和插件内置技能：这些还没有进入第一版。
- 没有删除功能。
- 编辑器是原始文本编辑，不校验 frontmatter 的完整 YAML 语法；写坏了会被技能提供方按现有规则忽略。

## 安全边界

Host 侧注册的是登录态要求的同源路由 `/dshx/skills`：只接受 JSON、校验同源，只读写上述两个用户目录下的技能文件，拒绝软链到目录外的路径，单个文件上限 512 KiB。

## 安装

```sh
dsh plugin --profile web add --save-exact "<仓库路径>/plugins/skills-editor"
```

装完重启 `dsh web`，刷新页面，左侧栏会出现 **Skills**。
