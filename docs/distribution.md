# 分发：URL 安装与插件市场

每个 `plugins/<name>` 都是独立 bundle，可以走三种分发方式。

## 从 URL 安装

DSH 的安装接口接受 pnpm 能装的 spec。

### Git URL（推荐）

```sh
dsh plugin --profile web add --save-exact \
  'git+https://github.com/suraciii/dshx.git#<40位commit>&path:/plugins/<name>'
```

- `#<commit>` 必须是完整的 40 位 SHA；分支和 tag 不可复现，市场索引也拒绝。
- `path:` 指向 monorepo 里的包目录，不能指向仓库根。
- 私有仓库需要本机 pnpm/git 已有凭据；Discover 里的安装同样经 pnpm，凭据来自本机。
- `pnpm print:install` 会按当前 HEAD（或 `--commit`）输出可直接复制的命令。

### tarball URL

```sh
dsh plugin --profile web add --save-exact 'https://example.com/dshx-<name>-0.1.0.tgz'
```

在包目录运行 `npm pack` 生成；打进 tarball 的文件由 `package.json` 的 `files` 决定。

### registry（可选，本仓库不发 npm）

```sh
dsh plugin --profile web add --save-exact @dshx/<name>@0.1.0
```

## 作为插件市场

DSH 的插件市场是一个静态 JSON 索引，按 [`dsh-plugin-market-index`](https://www.npmjs.com/package/@deepseek-ai/dsh-plugin-market-index) 的 format 1 校验。用户在 **Plugins → Discover** 里添加索引 URL，浏览并安装。本仓库负责生成并提交这个索引。

```sh
pnpm market         # 生成 market/index.json
pnpm market --check # 只校验现有索引
```

索引地址（默认 `main` 分支）：

```text
https://raw.githubusercontent.com/suraciii/dshx/main/market/index.json
```

使用前提：

- 仓库公开可读（raw URL 和 git 拉取都不带 token），或者改成自建静态托管 + 公开可达的 git 源。
- Plugins 页里有 **Custom plugin indexes** 开关，打开后才会出现 **Discover** 标签。
- 索引里的 commit 必须已经 push，否则安装阶段拉不到。

### 索引内容

每个插件一条：`name`、`title`、`description`、`icon`、`repository`、`versions[]` 和 `dist-tags.latest`。本地插件的 `title`/`description` 取自 `locale/*.json`，`icon` 内联成 data URL（≤ 32 KiB，索引保持单文件、不依赖同源静态资源），`repository` 指向本仓库的 `plugins/<name>`。第三方插件条目来自 `market/upstream.json`，`icon` 可选，`source` 可以是 npm 或 git。

每个版本：

```json
{
  "version": "0.1.0",
  "publishTimestamp": 1790000000,
  "source": {
    "type": "git",
    "url": "https://github.com/suraciii/dshx",
    "commit": "<40位 SHA>",
    "path": "plugins/<name>"
  },
  "engines": { "dsh": ">=0.2.2-rc.5 <0.4.0" }
}
```

本地插件版本的 `publishTimestamp` 取钉住 commit 的 committer 时间；npm 条目取 package 的发布时间。`engines.dsh` 原样复制来源 manifest 的范围，来源没声明时留空。

### 发布流程

1. 改插件，`pnpm check && pnpm test` 通过。
2. bump `plugins/<name>/package.json` 的 `version`。
3. commit 并 push —— 索引会钉在这个 commit 上。
4. `pnpm market`（需要时 `--commit <tag|sha>` 指定发布点）。
5. commit `market/index.json` 并 push。

`pnpm market` 会验证钉住的 commit 里确实有当前版本，工作区没提交或没 bump 版本都会直接报错。

### 索引对本地插件是 append-only 的

对本地插件，生成器保留索引里已有版本及它们的 commit pin，只有新版本号才会新增条目；第三方条目每次都由 `market/upstream.json` 重新生成。所以：

- 本地插件同一个版本只发布一次；改了代码要 bump 版本才会体现在市场里。
- 不要手改 `market/index.json`；改插件后重跑 `pnpm market`。
- 索引不会列出未发布的版本。

### 收录第三方插件（不托管代码）

`market/upstream.json` 是第三方插件的精选清单，`pnpm market` 会把它合并进 `market/index.json`。代码不在本仓库，安装来自 npm registry 或对方仓库里的固定 commit。

npm 插件：

```sh
pnpm market:add dsh-mermaid@0.5.2   # 省略版本则用 latest
pnpm market
```

`market:add` 从 npm registry 读取版本、发布时间、`engines.dsh`、描述和仓库地址，写入 `market/upstream.json`；它只接受在 npm manifest 里声明了 `dsh.bundle.patch` 的包。之后可以手改 `title` / `description`。图标放在 `market/icons/<name>.svg`，在条目里加 `"iconFile": "icons/<name>.svg"`（≤ 32 KiB，生成时内联为 data URL）。

Git 插件直接写进 `market/upstream.json`：

```json
{
  "name": "dsh-plugin-foo",
  "title": { "en": "Foo" },
  "versions": [{
    "version": "0.3.0",
    "publishTimestamp": 1790000000,
    "source": {
      "type": "git",
      "url": "https://github.com/owner/repo",
      "commit": "<40位 SHA>",
      "path": "packages/foo"
    },
    "engines": { "dsh": ">=0.2.2-rc.5 <0.4.0" }
  }]
}
```

- 索引的 `source` 只支持 `npm` 和 `git`；tarball URL 不能写进索引，但可以直接用 `dsh plugin add` 安装。
- git 的 `commit` 必须是完整 SHA，安装时从对方仓库拉取，不经过本仓库。
- `engines.dsh` 从对方 manifest 原样抄；对方没声明就留空 `{}`，安装时 DSH 会按实际 manifest 重新校验。
- 一个插件可以累加多个版本条目；`pnpm market` 不联网，`market:add` 才访问 npm registry。
- 索引是未签名的精选声明，不构成背书；第三方插件代码在 DSH 进程内运行，安装前先看来源。

### 换托管位置

索引默认指向 `https://raw.githubusercontent.com/suraciii/dshx/main/market/index.json`，由 `scripts/project.mjs` 里的 `REPOSITORY_URL` 推导。换 GitHub Pages、对象存储或内网静态站时改这一处；图标已内联，不需要额外的同源资源。

## DSH 版本下限

`engines.dsh` 当前是 `>=0.2.2-rc.5 <0.4.0`，覆盖已验证的 0.2/0.3 区间。DSH 发新版后：

1. 先跑 `pnpm compat`（可指定 `--dsh next` 或具体版本）；
2. 矩阵绿就不需要改插件，把新版本补进 `docs/compatibility.md`；
3. 矩阵红才修代码、bump 版本并按上面的流程重新发布；
4. 新的 breaking minor（0.4 正式版）会被上界拒绝，验证后再扩上界。

旧版本条目保留旧范围，DSH 会按范围拒绝不兼容的版本。见 [compatibility.md](compatibility.md)。
