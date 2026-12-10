# System monitor

在左侧栏加一个可配置的 **System monitor** 面板，并在侧栏底部显示所选指标的摘要。

## 默认显示

- **CPU**：总占用、用户态/内核态/空闲、每核占用、1 分钟负载、运行时长。
- **内存**：已用/总量、可用、缓存、缓冲、交换分区。
- **硬盘**：根分区或最紧张的所选挂载点；下方列出所选挂载点的已用/总量、剩余空间和类型。

侧栏底部默认显示 CPU 和内存；点击摘要打开面板。未放入摘要的已选指标进入严重告警时，摘要会显示一个圆点。

## 自定义

面板右上角的 **自定义** 打开设置抽屉：

- **指标**：至少选择一个；默认 CPU、内存、硬盘。
- **硬盘挂载**：自动模式显示所有本地挂载点，排除伪文件系统和网络盘；指定模式可逐项选择，包括网络盘和小分区。
- **侧栏摘要**：最多两个已选指标，可整体关闭。

设置保存在 Host 的 `$DSH_HOME/system-monitor/preferences.json`，不写 profile，不触发插件重启。保存采用 revision 校验；并发编辑会提示重新打开设置。

如果 DSH 进程恰好在一个极短的写偏好锁窗口内崩溃，可能留下 `preferences.json.lock` 或 `preferences.json.lock.reclaim`，后续保存会提示锁定而不再写入。先停止 DSH，删除这两个锁文件，再重启即可；不要在其他 DSH 实例运行时删除。

## 数据来源

数据由 [systeminformation](https://systeminformation.io/) 采集（MIT，零运行时依赖）。Host 侧注册：

- `GET /dshx/system-monitor`：按偏好返回启用的 section；
- `GET/PUT /dshx/system-monitor/preferences`：读取/保存展示偏好与挂载点目录。

路由要求 DSH 登录态；写入还要求同源 JSON。CPU/内存与硬盘使用独立采样和缓存，单个 section 失败只影响对应卡片。

## 不包含

- 不做 GPU、CPU 温度、磁盘读写速率、网络吞吐、Top 进程、电池。这些指标已预留扩展位置，第一版先保证指标/挂载点/侧栏摘要的配置体验。
- 显示的是 DSH Host 进程所在机器；容器内的可见范围取决于运行环境。
- 内存“已用”取 working set（`active`，缺失时回退 `used`），面板同时列出缓存和可用内存。
- 不做历史存储，只有当前值和最近约两分钟的 CPU/内存走势。

## 安装

```sh
dsh plugin --profile web add --save-exact "<仓库路径>/plugins/system-monitor"
```

装完重启 `dsh web`，刷新页面，左侧栏会出现 **System monitor**。
