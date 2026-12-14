# 插件解剖

一个插件就是一个 **bundle**：一个 npm 包，`package.json` 里的 `dsh.bundle.patch` 指向一份 Cordis YAML patch。profile 的 `package.json` 列出选中的 bundle，启动时把每个 patch 叠加到配置上。

## 加载链路

```text
profile package.json (dsh.profile.bundles)
  → bundle 的 cordis.patch.yml
    → 插入插件行 { id, name, config }
      → Loader 解析 name 为 package
        → import 入口（index.js 的 apply，或默认导出的 service class）
          → apply(ctx, config) 注册 host 侧能力
```

- `cordis.patch.yml` 是 YAML 数组，元素可以是 `insert`（追加行）或一个按 `id` 覆盖已有行的对象。覆盖会整体替换该行的 `config`。
- 行 id 在 profile 内全局唯一；本仓库固定用 `dshx-<name>` 前缀。
- 一个 bundle 只声明自己的行，不要替别的插件插行；需要依赖它的服务时，在 README 里说明 profile 里要先有这个插件。

## Host 侧入口（index.js）

两种导出形式，**不能混用**：

```js
// 函数插件：具名导出 apply（可选 inject、Config）
export function apply(ctx, config) {}

// 服务插件：默认导出 service class
export default class MyService {}
```

- 用 `ctx.effect(() => disposer)` 或 `ctx.on(...)` 注册一切资源，并返回清理函数；不注册就只是个空 `apply`。
- 需要其他服务时写 `export const inject = ['tools', ...]`；可选服务用 `ctx.get(name)`，不要用属性代理。
- 有配置时导出 `export const Config`（schemastery 风格），并把默认值写进 patch 的 `config`。

## Web 客户端（client.js）

`package.json` 增加：

```json
"exports": { "./client": "./client.js" },
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": {
    "platform": "web",
    "immediately": true,
    "inject": ["@deepseek-ai/dsh-client-ui-conversation"]
  }
}
```

`client.js` 的形状固定：向浏览器的模块表注册一个惰性工厂，工厂 id 等于包名。

```js
window.__ModuleLoader__.load({
  id: '@dshx/<name>',
  factory(require) {
    const React = require('react')
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'dshx-<name>',
          order: 5,
        }, Component))
      },
    }
  },
})
```

- React 从模块表取，不要自带第二份；不支持的运行时依赖写进 `dsh.client.external`。
- 工厂体保持无副作用；样式、定时器、监听器在 `apply` 里用 `ctx.effect` 注册。
- 页面文字走客户端 locale 服务，不要硬编码。
- 选已有插槽（slot）而不是自己往 `document.body` 挂节点；`conversation.composer.dock` 是模板默认的装饰位。

## 显示元数据

Plugins 页和 Settings 会在**不激活插件**的情况下读取：

- `locale/*.json` 的 `meta.title`、`meta.description`、`meta.detail`
- `exports` 暴露的 `./icon`（或 `package.json` 顶层的 `icon`，优先）

约定：

- 英文标题用 sentence case；每种语言各一份 locale，中文放 `zh.json`。
- 图标必须是包内路径，SVG/PNG/JPEG/WebP，≤ 256 KiB。
- `meta.detail` 指向的 Markdown 是详情页；不写就回退到包 README。缺文件或超过 1 MiB 会让详情页显示错误。
- `files` 必须覆盖所有运行时文件；本地 `link:` 安装不做打包过滤，但发布和 Git 安装会。

## 安装形态

| 形态 | 命令 | 特点 |
|---|---|---|
| 本地目录 | `dsh plugin --profile web add --save-exact /abs/plugins/<name>` | pnpm 存成 `link:`，改文件即生效 |
| Git 子目录 | `dsh plugin --profile web add --save-exact 'git+https://github.com/suraciii/dshx.git#<commit>&path:/plugins/<name>'` | 固定 commit，可复现 |
| npm | `dsh plugin --profile web add --save-exact @dshx/<name>@<version>` | 需要先发布 |

安装后 DSH 校验 `engines.dsh`（或 `peerDependencies` 里的 `@deepseek-ai/dsh*` 范围）与本机版本是否匹配，不匹配拒绝加载。

## 升级 DSH 后

1. 先跑 `pnpm compat`（默认覆盖区间下界、`latest`、`next`；也可指定版本），确认现有区间能否直接加载。
2. 矩阵绿：不需要改插件，把新版本补进 [compatibility.md](compatibility.md)；再装进 profile 实际打开面板、设置页看一眼（矩阵只查路由和启动清单，不查 UI/槽位）。
3. 矩阵红：修代码后重跑完整的 `pnpm compat`（不要只跑失败的那个版本），再跑 `pnpm check && pnpm test`，必要时 bump 版本。
4. 新的 breaking minor（0.4 正式版）会被 `engines.dsh` 上界拒绝；把该版本加入矩阵与其他版本一起跑，绿了再扩上界。

不要靠版本豁免绕过：改范围或修代码比申请豁免可靠。
