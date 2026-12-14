# dshx

个人 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件 monorepo。每个 `plugins/<name>` 是一个独立 bundle，装进某个 DSH profile 后对该 profile 的所有会话生效。

## 命名

- 仓库 `dshx`（GitHub `suraciii/dshx`）：`dsh` + `x`，表示 DSH extensions。npm 上 `dshx` 尚未被占用。
- 插件包 `@dshx/<name>`，目录 `plugins/<name>`，插件行 id `dshx-<name>`（`cordis.patch.yml` 里，profile 内全局唯一）。
- 显示名用英文 sentence case（只大写第一个词），例如 `Skill editor`；中文名写在 `locale/zh.json`。

## 结构

```
plugins/<name>/              一个插件一个目录，互不引用
├── package.json             bundle 清单：dsh.bundle.patch、exports、files、engines
├── cordis.patch.yml         向 profile 插入插件行
├── index.js                 Host 侧入口（ESM，无构建）
├── client.js                Web 客户端入口（仅 --ui 插件）
├── locale/{en,zh}.json      显示名、描述、详情页路径
├── icon.svg                 插件图标（< 256 KiB）
├── docs/DETAIL.md           Plugins 页的详情文档
├── README.md
└── tests/plugin.test.mjs    node:test 单测
scripts/                     脚手架、校验、市场索引、安装命令
templates/plugin/            新插件模板
market/index.json            插件市场索引（生成物，不手改）
market/upstream.json         第三方插件精选列表（不托管代码）
```

字段含义、加载链路和安装形态见 [docs/plugin-anatomy.md](docs/plugin-anatomy.md)；URL 安装和市场发布见 [docs/distribution.md](docs/distribution.md)；DSH 升级与兼容策略见 [docs/compatibility.md](docs/compatibility.md)。

## 当前插件

| 插件 | 能力 |
|---|---|
| [command-reminders](plugins/command-reminders/README.md) | 给 shell 命令配提醒规则：命中规则后在工具结果后注入一段提示词，未配置不生效 |
| [skills-editor](plugins/skills-editor/README.md) | 左侧栏 **Skills** 面板：浏览、编辑、新建 `~/.dsh/skills` 与 `~/.agents/skills` 下的技能文件 |
| [system-monitor](plugins/system-monitor/README.md) | 可配置的 CPU / 内存 / 硬盘面板：选择指标、挂载点与侧栏摘要 |

## 新建插件

```sh
pnpm install
pnpm new-plugin skill-editor --ui \
  --title "Skill editor" \
  --description "Browses and edits installed agent skills."
```

- 默认只生成 Host 侧；`--ui` 额外生成 `client.js` 和 `dsh.client` 声明。
- 生成后先填掉三个 TODO，`pnpm check` 才会通过：
  - `plugins/<name>/locale/en.json` 的 `meta.description`
  - `plugins/<name>/locale/zh.json` 的 `meta.title`、`meta.description`
  - `plugins/<name>/docs/DETAIL.md`
- 需要改包名或行 id 时，改 `package.json`、`cordis.patch.yml`、`client.js` 三处即可。

## 校验与测试

```sh
pnpm check   # 清单、patch、locale、图标、files 覆盖、入口语法、市场索引
pnpm test    # 递归执行各插件的 node:test
pnpm compat  # 在真实 DSH 版本上启动插件（默认：区间下界 + npm latest + next）
```

`pnpm check` 在 `plugins/` 为空时直接通过，适合刚建仓库时跑。

`pnpm compat --dsh <版本>` 会在临时目录里安装指定 DSH、启动 `dsh web`，检查 Host 路由和 Client 启动清单。DSH 发新版时先跑它；绿则不需要发版，红才修。见 [docs/compatibility.md](docs/compatibility.md)。

## 安装到 profile

开发时用本地目录。pnpm 会存成 `link:`，改文件后 profile 重新组合即生效：

```sh
dsh plugin --profile web add --save-exact "$PWD/plugins/<name>"
```

从 URL 安装（固定 commit、monorepo 子目录）：

```sh
dsh plugin --profile web add --save-exact \
  'git+https://github.com/suraciii/dshx.git#<40位commit>&path:/plugins/<name>'
```

tarball URL 和可选的 registry 安装方式见 [docs/distribution.md](docs/distribution.md)。`pnpm print:install` 按当前 `$DSH_PROFILE`（默认 `web`）打印本地和 Git 两条命令，Git 命令直接带上 HEAD 的 commit。

装完重启 `dsh web` 并刷新页面，在 **Plugins** 页确认 bundle 已启用；之后改 Host 代码或 patch 时，用 **Plugins** 页重新启用一次（`set_plugin` 会触发重新组合），或重启。

卸载：`dsh plugin --profile web remove @dshx/<name>`，再到 **Plugins** 页取消选中。

## 作为插件市场（Discover）

本仓库同时是一个 DSH 自定义插件索引：

```sh
pnpm market                        # 生成 market/index.json（format 1）
pnpm market --check                # 只校验
pnpm market:add <name>[@<version>] # 收录第三方 npm 插件（不托管代码）
```

提交后的索引地址：

```text
https://raw.githubusercontent.com/suraciii/dshx/main/market/index.json
```

在 **Plugins** 页确认 **Custom plugin indexes** 已打开（没有 **Discover** 标签时先开它），进入 **Discover → 添加索引** 填上面的 URL，即可浏览和安装。索引只列出已发布的版本：本地插件钉 commit，第三方 npm 插件钉版本。

第三方插件可以只登记、不托管代码：在 `market/upstream.json` 里写 npm 或 git 源（`pnpm market:add` 能直接从 npm registry 生成条目），`pnpm market` 合并进索引，安装仍从 npm 或对方的 git 仓库进行。见 [docs/distribution.md](docs/distribution.md#收录第三方插件不托管代码)。

## 约定

- **不构建。** 仓库里提交的 ESM JavaScript 就是 DSH 直接加载的代码，没有 `lib/`、没有编译步骤；官方插件模板和 `window.__ModuleLoader__` 客户端格式也都是纯 JS。
- **一插件一 bundle，互不引用。** 插件按 Git 子目录单独安装，`workspace:*` 在仓库外解析不了，所以插件之间不共享包；要复用就复制。
- **不 import DSH 运行时。** Host 侧服务从 `ctx` 取；客户端只从模块表 `require('react')`，不直接引 `@deepseek-ai/dsh-*`。
- **显示元数据属于交付物。** `locale/*.json`、`icon.svg`、`docs/DETAIL.md` 缺一不可。
- **`engines.dsh` 覆盖已验证的 DSH 大版本区间**（当前 `>=0.2.2-rc.5 <0.4.0`）。同一条 0.2/0.3 升级不再需要逐个插件改；只有新的 breaking minor（0.4 正式版）或兼容矩阵失败时才收紧/扩展，见 [docs/compatibility.md](docs/compatibility.md)。
- **市场索引是生成物。** `market/index.json` 由 `pnpm market` 产出：本地插件条目钉住已发布的 commit，第三方条目钉住 npm 版本或对方 git commit，不要手改。本地插件没 bump 版本就不会产生新条目；第三方条目维护在 `market/upstream.json`，改完重跑 `pnpm market`。
- **profile 不手改。** 安装、卸载、禁用走 `dsh plugin` 或 **Plugins** 页，不手写 profile 的 `package.json` 与 `cordis.patch.yml`。
- 每个插件注册的资源都要用 `ctx.effect` / `ctx.on` 并返回清理函数；可注册的贡献都是 effect。

## 分发策略：只走 Git

不发布到 npm。所有插件只通过本仓库的 Git 安装或 Discover 索引分发，包保持 `private: true`；安装和更新都钉 commit，升级 = 换到新 commit。这样没有 npm scope、发布权限和 registry 依赖，安装链路只需要这个公开仓库。

以后如果确实要发 npm，再注册 scope、去掉 `private`、补 `publishConfig`；在此之前不需要任何 npm 发布流程。

## License

MIT
