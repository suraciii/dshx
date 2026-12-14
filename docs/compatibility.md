# 版本兼容策略

dshx 的插件声明一个经过验证的 DSH 版本区间，而不是把 `engines.dsh` 钉在本机当前版本上。DSH 发布新的 0.2/0.3 预发布或补丁时，插件通常**不需要发版**；只有兼容矩阵变红，或进入新的 breaking minor 正式版时才需要动插件。

## 当前声明

| 插件 | `engines.dsh` |
|---|---|
| `@dshx/skills-editor` | `>=0.2.2-rc.5 <0.4.0` |
| `@dshx/system-monitor` | `>=0.2.2-rc.5 <0.4.0` |
| `@dshx/command-reminders` | `>=0.2.2-rc.5 <0.4.0` |

DSH 用 SemVer 检查这个区间，并开启 `includePrerelease`（[plugin-compatibility.ts](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/src/plugin-compatibility.ts)）。因此：

- 覆盖 npm `latest`、`next` 以及 0.2/0.3 之间的所有预发布、补丁版本；dist-tag 指向会移动，矩阵每次按标签实际解析到的版本跑；
- 接受 0.4.0 的预发布（例如 `0.4.0-alpha.1`），让 CI 能提前发现下一轮破坏；
- 拒绝 0.4.0 正式版及以后，直到在矩阵里验证并扩上界。

## 已验证的版本

| DSH | 验证时的渠道 | 结果 |
|---|---|---|
| `0.2.2-rc.5` | 区间下界（当时 npm `latest`） | Host 路由、Client 启动清单、侧栏面板均通过 |
| `0.2.3-alpha.3` | 当前源码 checkout | 同上 |
| `0.3.0-rc.1` | npm `next`（验证后 `latest` 也移到该版本） | 同上；另外人工检查了 Skills 面板、System monitor 面板和底部 CPU/内存摘要正常渲染 |

表内渠道是 2026-12-14 的状态；`latest` 在验证期间从 `0.2.2-rc.5` 移到了 `0.3.0-rc.1`，所以文档只把标签当作入口，不承诺标签长期指向某个版本。`pnpm compat` 会验证 Host 路由和 Web 启动清单；面板像素级回归不自动验证，见文末限制。

## 为什么能少跟版

1. **区间跨预发布。** 一条 `>=0.2.2-rc.5 <0.4.0` 就覆盖了整条 0.2/0.3 线，不需要为每个 alpha/rc 改清单。
2. **只注册稳定扩展面。** Host 侧只用 `ctx.webServer.register`、`ctx.on('tools/post-execute')`、`ctx.inject`；Client 侧只用 `ctx.slots.register` / `ctx.slots.inject`、`ctx.locale`、`ctx.layout.selectPanel`。不 import `@deepseek-ai/*`，不依赖内部 DOM 结构、主题类名或实验性设置槽位。
3. **惰性注册天然降级。** `ctx.inject(['webServer'])` 和 `ctx.slots.inject('some.slot', …)` 只在依赖存在时执行；DSH 移除或重命名某个槽位时，插件少一块 UI，而不是启动失败。
4. **矩阵自动发现破坏。** CI 每周和改动插件/兼容脚本的 PR 都用真实 DSH 安装包启动插件；红灯才需要修，绿灯不改代码。

### 取舍：为什么不干脆去掉 `engines.dsh`

DSH 对没有 `engines.dsh` 的插件不做版本检查，等于"任何版本都装"。这确实永远不会因为升级被拒，但新版本破坏插件时也没有安装期提示，可能带病运行；所以这里选择"宽但有限"的区间，而不是无限制。精确版本豁免（`dsh plugin allow-version`）同样只留给用户临时自救，不进入发布流程。

## DSH 发新版时怎么做

1. 等 `compat` 工作流的 `latest`、`next` 行跑完，或本地执行 `pnpm compat`。
2. **绿**：不发版。需要时只在本文档补一行已验证版本；仍装进 profile 实际打开面板和设置页看一眼（矩阵不检查 UI）。
3. **红**：
   - 对照 DSH 的 `docs/upgrade-guide/` 修复插件代码；
   - bump 插件版本；
   - 重跑完整的 `pnpm compat`（不要只跑失败的那个版本），全部通过后合入；
   - 合并、推送后运行 `pnpm market`，并把生成的 `market/index.json` 提交、推送。
4. **0.4.0 正式版**：安装期会以 `incompatible-version` 拒绝。先临时把 `engines.dsh` 上界改到 `<0.5.0`，跑默认完整矩阵 `pnpm compat`，再单独跑 `pnpm compat --dsh 0.4.0`（显式 `--dsh` 会替换默认 specs，不会叠加）；绿了再保留新上界并发版，红了就修到绿为止。
5. **不要**把 `dsh plugin allow-version` 的精确版本豁免当作兼容策略：它绕过版本检查，只适合用户临时自救，不进入 dshx 的发布流程。

## 本地与 CI

```sh
pnpm compat                                  # 默认矩阵：engines 下界 + npm latest + next
pnpm compat --dsh 0.3.0-rc.1                 # 指定版本
pnpm compat --dsh 0.2.3-alpha.3 --keep       # 保留临时目录、profile 转储和 web 日志
pnpm compat --plugin skills-editor --dsh next # 只测一个插件
```

脚本在 `scripts/compat.mjs`，每次运行都会：

- 在系统临时目录里用 npm 安装指定 DSH 版本，创建一次性 `DSH_HOME` 和 `web` profile；
- 用 `dsh plugin add` 安装所有 bundle（走真实的版本检查和 patch 组合）；
- 启动 `dsh web --port 0`，用打印出的 token 换取 cookie；
- 请求登记在 `ROUTES` 里的 Host 路由（`/dshx/skills`、`/dshx/system-monitor/preferences`、`/dshx/command-reminders/settings`），并检查 Web 插件在 HTML 启动清单里的 `client.js`；没有路由的 Host-only 插件只验证 profile 行并打印覆盖提示；
- 结束后关闭进程并删除临时目录；加 `--keep` 时保留 `web.log` 和 `profile-dump.txt`。

CI 配置见 `.github/workflows/compat.yml`：改动插件/兼容脚本的 PR、主分支推送和每周一定时各跑一次；矩阵是固定的区间下界、开发版、`latest` 和 `next`。

## 写新插件时的约束

- 只用 `ctx` 提供的服务；需要可选服务时用 `ctx.inject`，需要槽位时用 `ctx.slots.inject`，不要假设它们一定存在。
- 不直接 import `@deepseek-ai/*`；Client 只从模块表取 `react`。
- 不依赖 DOM 层级、内部类名、实验性槽位（例如设置页的行槽位、Session 面板指示器）；需要样式时用主题 CSS 变量。
- 对用户点击触发的可预期异常做兜底，例如 `ctx.layout.selectPanel` 在面板未注册时会抛错，应捕获并降级。
- Host-only 插件没有 HTTP 路由时矩阵只验证 profile 组合；如果插件注册了路由，把路由加进 `scripts/compat.mjs` 的 `ROUTES` 才会得到探测。
- 可见文案走 `locale/*.json`。
- `engines.dsh` 只在矩阵验证后扩展上界，不钉单个 patch。

## 已知限制

- DSH 仍在 0.x，不承诺 0.4+ 一定兼容；区间内的兼容性建立在矩阵和惰性注册上，是尽力而为。
- `pnpm compat` 验证 Host 路由和 Client 启动清单，不执行 Client 的 `apply`、不检查槽位、不覆盖交互和视觉回归；这些仍靠人工装进 profile 检查或截图对比。
- 兼容不等于功能不变：DSH 若移除某个槽位，插件会安静地少一块入口，只能靠人工 UI 检查发现；矩阵不会报错。
- 市场索引按 commit 钉版本，与兼容性解耦：代码或区间有变就必须 bump 版本并重新 `pnpm market`，再把生成的索引提交、推送，才会出现在 Discover。
