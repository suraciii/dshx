// Web half of the configurable system monitor. It registers a panel in the
// sidebar, a live summary above the Settings row, and a settings drawer that
// edits the user's metric, mount, and footer choices through the Host route.
window.__ModuleLoader__.load({
  id: '@dshx/system-monitor',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dshxSystemMonitor'
    const PANEL_ID = 'dshx-system-monitor'
    const BASE = '/dshx/system-monitor'
    const POLL_MS = 3000
    const REQUEST_TIMEOUT_MS = 10_000
    const HISTORY_LIMIT = 48
    const WARN_PERCENT = 70
    const CRITICAL_PERCENT = 90
    const METRIC_IDS = ['cpu', 'memory', 'disk']
    const COMPACT_METRICS = ['cpu', 'memory', 'disk']

    /** A fresh copy of the defaults; keep in sync with the Host preferences. */
    function defaultPreferences() {
      return {
        version: 1,
        metrics: ['cpu', 'memory', 'disk'],
        disk: { mounts: 'auto' },
        footer: { enabled: true, metrics: ['cpu', 'memory'] },
      }
    }

    const zh = {
      title: '系统监视器',
      subtitle: '本机 CPU、内存与硬盘的实时占用',
      customize: '自定义',
      refresh: '刷新',
      retry: '重试',
      statusLive: '实时',
      statusLoading: '读取中',
      statusError: '不可用',
      statusStale: '重试中',
      statusPartial: '部分可用',
      loading: '正在读取系统资源…',
      errorTitle: '无法读取系统资源',
      errorBody: 'Host 进程没有返回采样结果。请查看 DSH 服务端日志，或稍后重试。',
      errorSampleFailed: 'Host 采集系统资源时失败了。',
      errorNetwork: '无法连接 Host。',
      errorTimeout: 'Host 在限定时间内没有响应。',
      errorUnexpected: 'Host 返回了无法识别的数据。',
      errorBusy: '上一轮采样还没有结束，请稍后重试。',
      errorUnknown: '发生了未知错误。',
      errorCode: '错误码：{code}',
      sectionError: '暂时无法读取这项数据。',
      retrySection: '重试',
      staleNotice: '上次刷新失败，正在显示之前的采样。',
      updatedAt: '更新于 {time}',
      interval: '每 {seconds} 秒自动刷新',
      source: '本机资源由 systeminformation 采样。',
      cpu: 'CPU',
      memory: '内存',
      disk: '硬盘',
      diskUsage: '硬盘使用',
      diskMounts: '挂载点',
      diskUsed: '已用',
      diskFree: '剩余',
      diskNoMounts: '没有可显示的挂载点',
      diskNoMountsHint: '打开自定义，选择要监控的挂载点。',
      mountsCount: '{n} 个挂载点',
      diskNetwork: '网络盘',
      diskLocal: '本地',
      diskSummary: '{path} · {used} / {total}',
      diskFreeLine: '剩余 {free}',
      coresSubline: '{cores} 核心 · {speed} GHz',
      inUse: '已用',
      available: '可用',
      cached: '缓存',
      buffers: '缓冲区',
      swap: '交换分区',
      load: '1 分钟负载',
      loadCores: '{percent}%，共 {cores} 核心',
      cores: 'CPU 核心',
      coreCount: '{n} 核心',
      coreTitle: '核心 {index}',
      coreShort: '核{index}',
      host: '主机',
      hostname: '主机名',
      system: '系统',
      kernel: '内核',
      arch: '架构',
      uptime: '运行时长',
      cpuUser: '用户态',
      cpuSystem: '内核态',
      cpuIdle: '空闲',
      memoryDetails: '内存明细',
      none: '无',
      footerCpu: 'CPU',
      footerMemory: '内存',
      footerDisk: '硬盘',
      footerLoading: '正在读取资源…',
      footerError: '暂时无法读取资源。打开系统监视器查看。',
      footerSummaryOpen: '{detail}。打开系统监视器。',
      footerStaleOpen: '{detail}。上次刷新失败。打开系统监视器。',
      footerAlertSuffix: '另有 {metrics} 告警。',
      listSeparator: '，',
      durationDays: '{n} 天',
      durationHours: '{n} 小时',
      durationMinutes: '{n} 分钟',
      durationSeconds: '{n} 秒',
      settingsTitle: '自定义系统监视器',
      settingsIntro: '选择要显示的指标、硬盘挂载点和侧栏摘要。设置保存在这台机器上。',
      settingsClose: '关闭',
      metricsGroup: '指标',
      metricsHint: '至少选择一个指标。',
      metricCpuDesc: '总占用、每核、1 分钟负载与运行时长。',
      metricMemoryDesc: '已用、可用、缓存与交换分区。',
      metricDiskDesc: '分区使用率与所选挂载点。',
      diskOptions: '硬盘挂载',
      mountMode: '监控范围',
      mountAuto: '自动：所有本地挂载点',
      mountAutoHint: '排除系统伪分区和网络盘。',
      mountCustom: '指定挂载点',
      mountCustomHint: '只显示勾选的挂载点。',
      mountSelectLocal: '选择本地',
      mountRootOnly: '仅根分区',
      mountNetworkNote: '网络盘可能较慢，按需选择。',
      mountEmpty: '没有检测到可用的挂载点。',
      mountsLoading: '正在读取挂载点…',
      mountsError: '无法读取挂载点。',
      footerGroup: '侧栏摘要',
      footerEnabled: '在侧栏底部显示摘要',
      footerMetricsLabel: '摘要指标',
      footerHint: '最多选择两个指标；未放入摘要的指标出现告警时会显示圆点。',
      resetDefaults: '恢复默认',
      cancel: '取消',
      save: '保存',
      saving: '保存中…',
      settingsLoading: '正在读取设置…',
      settingsLoadError: '无法读取当前设置，显示的是默认值。',
      settingsUnavailable: '当前无法保存设置。',
      settingsConflict: '设置已在别处更新，请关闭后重新打开。',
      settingsBusy: '另一处正在保存设置，请稍后重试。',
      saveFailed: '保存失败：{reason}',
      noMetrics: '至少选择一个指标。',
      customMountsRequired: '请至少选择一个挂载点。',
      footerMetricsRequired: '请至少选择一个摘要指标。',
      footerMetricsMax: '摘要最多显示两个指标。',
      metricUnavailable: '此项不可用',
    }
    const en = {
      title: 'System monitor',
      subtitle: 'Live CPU, memory, and storage use of this machine',
      customize: 'Customize',
      refresh: 'Refresh',
      retry: 'Retry',
      statusLive: 'Live',
      statusLoading: 'Reading',
      statusError: 'Unavailable',
      statusStale: 'Retrying',
      statusPartial: 'Partial',
      loading: 'Reading system resources…',
      errorTitle: 'Could not read system resources',
      errorBody: 'The host did not return a sample. Check the DSH server log, then retry.',
      errorSampleFailed: 'The host failed while collecting system resources.',
      errorNetwork: 'Could not reach the host.',
      errorTimeout: 'The host did not answer in time.',
      errorUnexpected: 'The host returned unexpected data.',
      errorBusy: 'The previous sample is still running; retry shortly.',
      errorUnknown: 'An unknown error occurred.',
      errorCode: 'Error code: {code}',
      sectionError: 'This section is temporarily unavailable.',
      retrySection: 'Retry',
      staleNotice: 'The last refresh failed; showing the previous sample.',
      updatedAt: 'Updated {time}',
      interval: 'Updates every {seconds} s',
      source: 'Resources are sampled by systeminformation.',
      cpu: 'CPU',
      memory: 'Memory',
      disk: 'Storage',
      diskUsage: 'Disk usage',
      diskMounts: 'Mounts',
      diskUsed: 'Used',
      diskFree: 'Free',
      diskNoMounts: 'No mounts to show',
      diskNoMountsHint: 'Open Customize and choose the mounts to monitor.',
      mountsCount: '{n} mounts',
      diskNetwork: 'Network',
      diskLocal: 'Local',
      diskSummary: '{path} · {used} / {total}',
      diskFreeLine: '{free} free',
      coresSubline: '{cores} cores · {speed} GHz',
      inUse: 'In use',
      available: 'Available',
      cached: 'Cached',
      buffers: 'Buffers',
      swap: 'Swap',
      load: '1 min load',
      loadCores: '{percent}% of {cores} cores',
      cores: 'CPU cores',
      coreCount: '{n} cores',
      coreTitle: 'Core {index}',
      coreShort: 'C{index}',
      host: 'Host',
      hostname: 'Hostname',
      system: 'System',
      kernel: 'Kernel',
      arch: 'Architecture',
      uptime: 'Uptime',
      cpuUser: 'User',
      cpuSystem: 'System',
      cpuIdle: 'Idle',
      memoryDetails: 'Memory details',
      none: 'None',
      footerCpu: 'CPU',
      footerMemory: 'MEM',
      footerDisk: 'DISK',
      footerLoading: 'Reading resources…',
      footerError: 'Resources are unavailable. Open the system monitor.',
      footerSummaryOpen: '{detail}. Open the system monitor.',
      footerStaleOpen: '{detail}. The last refresh failed. Open the system monitor.',
      footerAlertSuffix: '{metrics} also needs attention.',
      listSeparator: ', ',
      durationDays: '{n}d',
      durationHours: '{n}h',
      durationMinutes: '{n}m',
      durationSeconds: '{n}s',
      settingsTitle: 'Customize system monitor',
      settingsIntro: 'Choose metrics, disk mounts, and the sidebar summary. These preferences stay on this machine.',
      settingsClose: 'Close',
      metricsGroup: 'Metrics',
      metricsHint: 'Choose at least one metric.',
      metricCpuDesc: 'Total, per-core, 1 min load, and uptime.',
      metricMemoryDesc: 'Used, available, cache, and swap.',
      metricDiskDesc: 'Filesystem usage and selected mounts.',
      diskOptions: 'Disk mounts',
      mountMode: 'Mounts to monitor',
      mountAuto: 'Automatic: all local mounts',
      mountAutoHint: 'Pseudo filesystems and network shares are excluded.',
      mountCustom: 'Selected mounts',
      mountCustomHint: 'Show only the checked mounts.',
      mountSelectLocal: 'Select local',
      mountRootOnly: 'Root only',
      mountNetworkNote: 'Network mounts may be slow; select them only when needed.',
      mountEmpty: 'No mounts were detected.',
      mountsLoading: 'Reading mounts…',
      mountsError: 'Could not read mounts.',
      footerGroup: 'Sidebar summary',
      footerEnabled: 'Show a summary at the sidebar foot',
      footerMetricsLabel: 'Summary metrics',
      footerHint: 'Choose up to two metrics. A metric outside the summary shows a warning dot when it needs attention.',
      resetDefaults: 'Reset defaults',
      cancel: 'Cancel',
      save: 'Save',
      saving: 'Saving…',
      settingsLoading: 'Reading settings…',
      settingsLoadError: 'Could not read the current settings; showing defaults.',
      settingsUnavailable: 'Settings cannot be saved right now.',
      settingsConflict: 'Settings changed elsewhere. Close and reopen this panel.',
      settingsBusy: 'Another editor is saving settings; retry shortly.',
      saveFailed: 'Save failed: {reason}',
      noMetrics: 'Choose at least one metric.',
      customMountsRequired: 'Choose at least one mount.',
      footerMetricsRequired: 'Choose at least one summary metric.',
      footerMetricsMax: 'Choose at most two summary metrics.',
      metricUnavailable: 'Not available',
    }

    const style = `
      .dshx-sm-page { --dshx-sm-track: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); display: flex; flex-direction: column; height: 100%; min-height: 0; overflow-y: auto; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-family: var(--ds-font-family-text, inherit); }
      .dshx-sm-page *, .dshx-sm-glance, .dshx-sm-glance * { box-sizing: border-box; }
      .dshx-sm-topbar { position: sticky; top: 0; z-index: 2; display: flex; align-items: flex-start; gap: 16px; padding: 18px 22px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); }
      .dshx-sm-heading { flex: 1; min-width: 0; }
      .dshx-sm-title { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.01em; }
      .dshx-sm-subtitle { margin: 4px 0 0; overflow: hidden; color: var(--dsw-alias-label-tertiary); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
      .dshx-sm-actions { display: flex; flex: none; align-items: center; gap: 8px; padding-top: 2px; }
      .dshx-sm-chip { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px; border-radius: 999px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 11.5px; white-space: nowrap; }
      .dshx-sm-chip-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
      .dshx-sm-chip[data-tone="ok"] .dshx-sm-chip-dot { background: var(--dsw-alias-state-success-primary); }
      .dshx-sm-chip[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-chip[data-tone="warn"] .dshx-sm-chip-dot { background: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-chip[data-tone="error"] { color: var(--dsw-alias-state-error-primary); }
      .dshx-sm-chip[data-tone="error"] .dshx-sm-chip-dot { background: var(--dsw-alias-state-error-primary); }
      .dshx-sm-button { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
      .dshx-sm-button:hover { background: var(--dsw-alias-card-fill-hover); }
      .dshx-sm-button:focus-visible, .dshx-sm-glance:focus-visible, .dshx-sm-chip-button:focus-visible, .dshx-sm-check:focus-within { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .dshx-sm-button:disabled { opacity: 0.5; cursor: default; }
      .dshx-sm-icon { display: inline-flex; flex: none; }
      .dshx-sm-content { width: 100%; max-width: 1080px; margin: 0 auto; padding: 16px 22px 8px; }
      .dshx-sm-notice { margin-bottom: 12px; padding: 9px 12px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-primary); font-size: 12.5px; }
      .dshx-sm-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
      .dshx-sm-card { --dshx-sm-accent: var(--dsw-alias-brand-primary); position: relative; padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
      .dshx-sm-card[data-tone="warn"] { --dshx-sm-accent: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-card[data-tone="critical"] { --dshx-sm-accent: var(--dsw-alias-state-error-primary); }
      .dshx-sm-card-title { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; font-weight: 500; }
      .dshx-sm-value { display: flex; align-items: baseline; gap: 2px; margin-top: 8px; font-variant-numeric: tabular-nums; }
      .dshx-sm-value-number { font-size: 38px; font-weight: 600; letter-spacing: -0.04em; line-height: 1; }
      .dshx-sm-value-unit { color: var(--dsw-alias-label-tertiary); font-size: 15px; }
      .dshx-sm-card-summary { margin: 8px 0 10px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; font-variant-numeric: tabular-nums; }
      .dshx-sm-card-summary.is-empty { color: var(--dsw-alias-label-tertiary); }
      .dshx-sm-spark { display: block; width: 100%; height: 44px; margin: 0 0 10px; overflow: visible; }
      .dshx-sm-spark-line { fill: none; stroke: var(--dshx-sm-accent); stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.6; }
      .dshx-sm-spark-area { fill: color-mix(in srgb, var(--dshx-sm-accent) 12%, transparent); stroke: none; }
      .dshx-sm-progress { height: 6px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track, color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)); }
      .dshx-sm-progress > span { display: block; height: 100%; border-radius: inherit; background: var(--dshx-sm-accent); transition: width 220ms ease; }
      .dshx-sm-card-detail { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin-top: 10px; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
      .dshx-sm-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 12px; }
      .dshx-sm-fact { padding: 14px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
      .dshx-sm-fact-label { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; letter-spacing: 0.02em; }
      .dshx-sm-fact-value { margin-top: 4px; font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
      .dshx-sm-fact-sub { margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dshx-sm-section { margin-top: 12px; padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
      .dshx-sm-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
      .dshx-sm-section-title { margin: 0; font-size: 13px; font-weight: 600; }
      .dshx-sm-section-note { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
      .dshx-sm-cores { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px 12px; }
      .dshx-sm-core { --dshx-sm-core-accent: var(--dsw-alias-brand-primary); display: grid; grid-template-columns: auto minmax(18px, 1fr) auto; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
      .dshx-sm-core[data-tone="warn"] { --dshx-sm-core-accent: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-core[data-tone="critical"] { --dshx-sm-core-accent: var(--dsw-alias-state-error-primary); }
      .dshx-sm-core-bar { height: 4px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track, color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)); }
      .dshx-sm-core-bar > span { display: block; height: 100%; border-radius: inherit; background: var(--dshx-sm-core-accent); }
      .dshx-sm-rows { display: flex; flex-direction: column; }
      .dshx-sm-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 7px 0; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 12.5px; font-variant-numeric: tabular-nums; }
      .dshx-sm-row:first-child { border-top: 0; }
      .dshx-sm-row-label { color: var(--dsw-alias-label-secondary); }
      .dshx-sm-row-value { color: var(--dsw-alias-label-primary); text-align: right; }
      .dshx-sm-row-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 8px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; font-variant-numeric: tabular-nums; }
      .dshx-sm-memory-bar { height: 6px; margin-bottom: 10px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track, color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)); }
      .dshx-sm-memory-bar > span { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
      .dshx-sm-disk-list { display: flex; flex-direction: column; gap: 12px; }
      .dshx-sm-disk-row { display: flex; flex-direction: column; gap: 6px; }
      .dshx-sm-disk-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .dshx-sm-disk-path { overflow: hidden; font-size: 12.5px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
      .dshx-sm-disk-meta { display: flex; justify-content: space-between; gap: 12px; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
      .dshx-sm-disk-bar { height: 5px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track); }
      .dshx-sm-disk-bar > span { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
      .dshx-sm-disk-row[data-tone="warn"] .dshx-sm-disk-bar > span { background: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-disk-row[data-tone="critical"] .dshx-sm-disk-bar > span { background: var(--dsw-alias-state-error-primary); }
      .dshx-sm-badge { flex: none; padding: 1px 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; color: var(--dsw-alias-label-tertiary); font-size: 10px; }
      .dshx-sm-empty { padding: 4px 0; color: var(--dsw-alias-label-tertiary); font-size: 12.5px; line-height: 1.6; }
      .dshx-sm-foot { display: flex; flex-wrap: wrap; gap: 4px 14px; width: 100%; max-width: 1080px; margin: 0 auto; padding: 14px 22px 24px; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
      .dshx-sm-loading { display: flex; align-items: center; gap: 10px; padding: 64px 22px; color: var(--dsw-alias-label-secondary); font-size: 13px; }
      .dshx-sm-loading-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-brand-primary); animation: dshx-sm-pulse 1.2s ease-in-out infinite; }
      .dshx-sm-error { max-width: 640px; margin: 28px auto; padding: 20px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
      .dshx-sm-error-title { margin: 0 0 6px; font-size: 14px; font-weight: 600; }
      .dshx-sm-error-body { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 1.6; }
      .dshx-sm-error-message { margin: 10px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .dshx-sm-error-code { margin: 6px 0 0; color: var(--dsw-alias-label-tertiary); font-family: var(--ds-font-family-code, monospace); font-size: 11.5px; overflow-wrap: anywhere; }
      .dshx-sm-error .dshx-sm-button { margin-top: 14px; }
      .dshx-sm-glance { --dshx-sm-track: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); display: flex; flex: 1 1 auto; align-items: center; gap: 10px; width: 100%; min-width: 0; height: 34px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; text-align: left; cursor: pointer; }
      .dshx-sm-glance:hover { background: var(--dsw-alias-card-fill-hover); color: var(--dsw-alias-label-primary); }
      .dshx-sm-glance-stat { display: flex; flex: 1 1 auto; align-items: center; gap: 5px; min-width: 0; }
      .dshx-sm-glance-stat:last-of-type { flex: 0 0 auto; }
      .dshx-sm-glance-label { color: var(--dsw-alias-label-tertiary); font-size: 10.5px; letter-spacing: 0.04em; }
      .dshx-sm-glance-meter { flex: 1 1 auto; min-width: 22px; max-width: 56px; height: 4px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track); }
      .dshx-sm-glance-meter > span { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
      .dshx-sm-glance[data-tone="warn"] .dshx-sm-glance-meter > span { background: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-glance[data-tone="critical"] .dshx-sm-glance-meter > span { background: var(--dsw-alias-state-error-primary); }
      .dshx-sm-glance-value { color: var(--dsw-alias-label-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
      .dshx-sm-glance-alert { width: 6px; height: 6px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-glance-rail { flex: none; position: relative; justify-content: center; width: 36px; height: 34px; padding: 0; }
      .dshx-sm-glance-rail-bars { display: flex; flex-direction: column; gap: 3px; width: 18px; }
      .dshx-sm-glance-rail-bars > span { height: 4px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track); }
      .dshx-sm-glance-rail-bars > span > span { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
      .dshx-sm-glance[data-tone="warn"] .dshx-sm-glance-rail-bars > span > span { background: var(--dsw-alias-state-warn-primary); }
      .dshx-sm-glance[data-tone="critical"] .dshx-sm-glance-rail-bars > span > span { background: var(--dsw-alias-state-error-primary); }
      .dshx-sm-glance-rail .dshx-sm-glance-alert { position: absolute; top: 4px; right: 4px; }
      .dshx-sm-overlay { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: flex-end; background: var(--dsw-alias-bg-mask-1); }
      .dshx-sm-drawer { display: flex; flex-direction: column; width: min(440px, 100%); height: 100%; overflow: hidden; border-left: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); font-family: var(--ds-font-family-text, inherit); }
      .dshx-sm-drawer-head { display: flex; align-items: flex-start; gap: 12px; padding: 18px 20px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .dshx-sm-drawer-title { margin: 0; flex: 1; font-size: 15px; font-weight: 600; }
      .dshx-sm-drawer-intro { margin: 4px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 1.55; }
      .dshx-sm-drawer-body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 20px 24px; }
      .dshx-sm-drawer-actions { display: flex; align-items: center; gap: 8px; padding: 12px 20px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-overlay); }
      .dshx-sm-drawer-actions > span { flex: 1; }
      .dshx-sm-close { width: 28px; height: 28px; padding: 0; justify-content: center; }
      .dshx-sm-settings-group { margin: 0 0 18px; padding: 0; border: 0; }
      .dshx-sm-settings-group:last-child { margin-bottom: 0; }
      .dshx-sm-settings-legend { padding: 0; margin: 0 0 8px; font-size: 12px; font-weight: 600; }
      .dshx-sm-settings-hint { margin: 6px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.55; }
      .dshx-sm-option { display: flex; align-items: flex-start; gap: 10px; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; }
      .dshx-sm-option + .dshx-sm-option { margin-top: 8px; }
      .dshx-sm-option input { flex: none; width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--dsw-alias-brand-primary); }
      .dshx-sm-option-main { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
      .dshx-sm-option-title { display: block; font-size: 12.5px; font-weight: 500; }
      .dshx-sm-option-desc { display: block; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.5; }
      .dshx-sm-choice { display: flex; align-items: flex-start; gap: 8px; margin-top: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dshx-sm-choice input { flex: none; width: 15px; height: 15px; margin: 2px 0 0; accent-color: var(--dsw-alias-brand-primary); }
      .dshx-sm-choice > span { display: flex; flex-direction: column; gap: 2px; line-height: 1.5; }
      .dshx-sm-mount-list { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
      .dshx-sm-mount-option { display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; }
      .dshx-sm-mount-option input { flex: none; width: 15px; height: 15px; margin: 2px 0 0; accent-color: var(--dsw-alias-brand-primary); }
      .dshx-sm-mount-main { display: flex; flex: 1; flex-direction: column; gap: 4px; min-width: 0; }
      .dshx-sm-mount-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .dshx-sm-mount-path { overflow: hidden; font-size: 12px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
      .dshx-sm-mount-bar { height: 4px; overflow: hidden; border-radius: 999px; background: var(--dshx-sm-track); }
      .dshx-sm-mount-bar > span { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
      .dshx-sm-mount-meta { color: var(--dsw-alias-label-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }
      .dshx-sm-inline-link { padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 11.5px; cursor: pointer; }
      .dshx-sm-inline-link:disabled { opacity: 0.45; cursor: default; }
      .dshx-sm-chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .dshx-sm-chip-button { height: 26px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; cursor: pointer; }
      .dshx-sm-chip-button[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); color: var(--dsw-alias-label-primary); }
      .dshx-sm-chip-button:disabled { opacity: 0.45; cursor: default; }
      .dshx-sm-inline-error { margin: 10px 0 0; padding: 8px 10px; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.5; }
      .dshx-sm-readonly { margin: 0 0 12px; color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 1.5; }
      @keyframes dshx-sm-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { .dshx-sm-loading-dot { animation: none; } .dshx-sm-progress > span { transition: none; } }
      @media (max-width: 720px) {
        .dshx-sm-topbar { flex-wrap: wrap; padding: 14px 16px 12px; }
        .dshx-sm-actions { width: 100%; justify-content: flex-end; }
        .dshx-sm-content, .dshx-sm-foot { padding-left: 16px; padding-right: 16px; }
        .dshx-sm-drawer { width: 100%; border-left: 0; }
        .dshx-sm-drawer-body { padding: 14px 16px 20px; }
        .dshx-sm-drawer-head, .dshx-sm-drawer-actions { padding-left: 16px; padding-right: 16px; }
      }
    `

    /** Read one display message from an unknown failure. */
    function messageOf(error) {
      return typeof error?.message === 'string' ? error.message : String(error)
    }

    /** Coerce a value to a finite number, or zero. */
    function number(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }

    /** Clamp a percentage into `[0, 100]`. */
    function clampPercent(value) {
      return Math.min(100, Math.max(0, number(value)))
    }

    /** Drop a trailing `.0` from a fixed decimal string. */
    function trimDecimal(value) {
      return value.replace(/\.0+$/, '')
    }

    /** Format a byte count in binary units with one decimal for gigabytes. */
    function formatBytes(value) {
      const bytes = Math.max(0, number(value))
      if (bytes >= 1024 ** 3) return `${trimDecimal((bytes / 1024 ** 3).toFixed(1))} GB`
      if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
      if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
      return `${Math.round(bytes)} B`
    }

    /** The bytes shown as memory in use: the working set, falling back to `used` only when it is absent. */
    function usedBytes(memory) {
      const active = memory?.active
      return typeof active === 'number' && Number.isFinite(active)
        ? Math.max(0, active)
        : number(memory?.used)
    }

    /** Memory in use as a percentage of total. */
    function memoryPercent(memory) {
      const total = number(memory?.total)
      return total <= 0 ? 0 : clampPercent((usedBytes(memory) / total) * 100)
    }

    /** One mount's used percentage, from its reported use or its byte counts. */
    function mountPercent(mount) {
      if (typeof mount?.use === 'number' && Number.isFinite(mount.use)) return clampPercent(mount.use)
      const size = number(mount?.size)
      return size <= 0 ? 0 : clampPercent((number(mount?.used) / size) * 100)
    }

    /** The selected mount with the highest usage, or undefined. */
    function worstMount(mounts) {
      let worst
      for (const mount of Array.isArray(mounts) ? mounts : []) {
        if (worst === undefined || mountPercent(mount) > mountPercent(worst)) worst = mount
      }
      return worst
    }

    /** Pick the accent tone for a CPU or memory percentage. */
    function toneFor(value) {
      const percent = clampPercent(value)
      if (percent >= CRITICAL_PERCENT) return 'critical'
      if (percent >= WARN_PERCENT) return 'warn'
      return 'normal'
    }

    /** Disk space gets its own, less eager thresholds. */
    function diskTone(value) {
      const percent = clampPercent(value)
      if (percent >= 95) return 'critical'
      if (percent >= 85) return 'warn'
      return 'normal'
    }

    /** Format an uptime in up to two localized units. */
    function formatUptime(seconds, t) {
      const total = Math.max(0, Math.floor(number(seconds)))
      const days = Math.floor(total / 86_400)
      const hours = Math.floor((total % 86_400) / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      if (days > 0) return `${t('durationDays', { n: days })} ${t('durationHours', { n: hours })}`
      if (hours > 0) return `${t('durationHours', { n: hours })} ${t('durationMinutes', { n: minutes })}`
      if (minutes > 0) return t('durationMinutes', { n: minutes })
      return t('durationSeconds', { n: total })
    }

    /** Render a local wall-clock time for the last successful sample. */
    function formatClock(timestamp) {
      return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    }

    /** Build the SVG path of a percentage history; a single value renders flat. */
    function sparklinePath(values, width = 100, height = 34, padding = 2) {
      const list = (Array.isArray(values) ? values : [])
        .map(value => clampPercent(value))
      const points = list.length === 0 ? [0, 0] : list.length === 1 ? [list[0], list[0]] : list
      const usable = Math.max(0, height - padding * 2)
      return points.map((value, index) => {
        const x = points.length === 1 ? 0 : (index / (points.length - 1)) * width
        const y = padding + (1 - value / 100) * usable
        const command = index === 0 ? 'M' : 'L'
        return `${command}${x.toFixed(2)} ${y.toFixed(2)}`
      }).join(' ')
    }

    /** Append one sample to both sparkline histories, keeping a fixed tail. */
    function appendHistory(history, value, limit = HISTORY_LIMIT) {
      const cpuLoad = value?.sections?.cpu?.load?.total
      const memory = value?.sections?.memory
      const cpu = typeof cpuLoad === 'number'
        ? [...history.cpu, clampPercent(cpuLoad)].slice(-limit)
        : history.cpu
      const memoryValues = memory === undefined
        ? history.memory
        : [...history.memory, memoryPercent(memory)].slice(-limit)
      return { cpu, memory: memoryValues }
    }

    /** The value of one section, or undefined when it is disabled or missing. */
    function sectionOf(value, id) {
      return value?.sections?.[id]
    }

    /** The last error reported for one section. */
    function sectionErrorOf(value, id) {
      return value?.errors?.[id]
    }

    /** One metric's current percentage, when data is available. */
    function metricPercent(metric, value) {
      if (metric === 'cpu') {
        const load = sectionOf(value, 'cpu')?.load?.total
        return typeof load === 'number' ? clampPercent(load) : undefined
      }
      if (metric === 'memory') {
        const memory = sectionOf(value, 'memory')
        return memory === undefined ? undefined : memoryPercent(memory)
      }
      if (metric === 'disk') {
        const mounts = sectionOf(value, 'disk')?.mounts
        if (!Array.isArray(mounts) || mounts.length === 0) return undefined
        return mounts.reduce((worst, mount) => Math.max(worst, mountPercent(mount)), 0)
      }
      return undefined
    }

    /** The label key for one metric in the footer or settings. */
    function metricLabelKey(metric) {
      if (metric === 'cpu') return 'footerCpu'
      if (metric === 'memory') return 'footerMemory'
      if (metric === 'disk') return 'footerDisk'
      return 'footerCpu'
    }

    /** A fresh preferences object, preserving custom empty mounts in the editor. */
    function normalizeClientPreferences(input, { draft = false } = {}) {
      const source = input !== null && typeof input === 'object' ? input : {}
      const requested = Array.isArray(source.metrics) ? source.metrics : []
      const metrics = METRIC_IDS.filter(id => requested.includes(id))
      const safeMetrics = metrics.length > 0 ? metrics : [...defaultPreferences().metrics]

      let mounts = 'auto'
      if (source.disk?.mounts !== 'auto' && Array.isArray(source.disk?.mounts)) {
        const paths = []
        for (const candidate of source.disk.mounts) {
          if (typeof candidate !== 'string') continue
          const path = candidate.trim()
          if (path === '' || path.includes('\0') || path.includes('\n') || paths.includes(path)) continue
          paths.push(path)
          if (paths.length === 16) break
        }
        mounts = paths
        if (!draft && paths.length === 0) mounts = 'auto'
      }

      const enabled = source.footer?.enabled !== false
      const requestedFooter = Array.isArray(source.footer?.metrics) ? source.footer.metrics : []
      let footerMetrics = enabled
        ? COMPACT_METRICS.filter(id => safeMetrics.includes(id) && requestedFooter.includes(id))
        : []
      if (!draft && enabled && footerMetrics.length === 0) {
        footerMetrics = COMPACT_METRICS.filter(id => safeMetrics.includes(id)).slice(0, 2)
      }
      if (footerMetrics.length > 2) footerMetrics = footerMetrics.slice(0, 2)

      return {
        version: 1,
        metrics: safeMetrics,
        disk: { mounts },
        footer: { enabled, metrics: footerMetrics },
      }
    }

    /** Build a coded request failure. */
    function requestFailure(code, message) {
      const error = new Error(message)
      error.code = code
      return error
    }

    /** Fetch one JSON document with the shared timeout and cancellation behavior. */
    async function requestJson(path, { method = 'GET', body, outerSignal } = {}) {
      const controller = new AbortController()
      const abort = () => controller.abort()
      outerSignal?.addEventListener('abort', abort, { once: true })
      const timer = setTimeout(abort, REQUEST_TIMEOUT_MS)
      try {
        let response
        try {
          response = await fetch(path, {
            method,
            credentials: 'same-origin',
            cache: 'no-store',
            headers: body === undefined ? { accept: 'application/json' } : {
              accept: 'application/json',
              'content-type': 'application/json',
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            signal: controller.signal,
          })
        } catch (error) {
          if (outerSignal?.aborted) throw requestFailure('aborted', 'request cancelled')
          if (controller.signal.aborted) throw requestFailure('timeout', 'request timed out')
          throw requestFailure('network', messageOf(error))
        }
        let payload
        try {
          payload = await response.json()
        } catch (error) {
          if (outerSignal?.aborted) throw requestFailure('aborted', 'request cancelled')
          if (controller.signal.aborted) throw requestFailure('timeout', 'request timed out')
          if (!response.ok) {
            throw requestFailure(`http-${response.status}`, `request failed (${response.status})`)
          }
          throw requestFailure('unexpected', `could not parse response (${messageOf(error)})`)
        }
        if (!response.ok || payload?.ok !== true) {
          const code = typeof payload?.error?.code === 'string' ? payload.error.code : `http-${response.status}`
          const message = payload?.error?.message
          throw requestFailure(code, typeof message === 'string' && message !== '' ? message : `request failed (${response.status})`)
        }
        return payload.value
      } finally {
        clearTimeout(timer)
        outerSignal?.removeEventListener('abort', abort)
      }
    }

    /** Fetch one snapshot from the authenticated Host route. */
    async function fetchSnapshot(outerSignal) {
      const value = await requestJson(BASE, { outerSignal })
      if (value === null || typeof value !== 'object') {
        throw requestFailure('unexpected', 'the host returned an unexpected snapshot')
      }
      // Accept the pre-configuration flat shape during a rolling host reload.
      if (value.sections === undefined && (value.cpu !== undefined || value.memory !== undefined)) {
        return {
          version: 2,
          sampledAt: value.sampledAt,
          host: value.host ?? {},
          sections: { cpu: value.cpu, memory: value.memory },
          errors: {},
          preferencesRevision: 0,
        }
      }
      if (value.sections === null || typeof value.sections !== 'object') {
        throw requestFailure('unexpected', 'the host returned an unexpected snapshot')
      }
      return value
    }

    /** Fetch the current display preferences; the mount catalog is opt-in. */
    async function fetchPreferences({ mounts = false, outerSignal } = {}) {
      return requestJson(`${BASE}/preferences${mounts ? '?mounts=1' : ''}`, { outerSignal })
    }

    /** Persist display preferences. */
    async function savePreferences(preferences, revision, outerSignal) {
      return requestJson(`${BASE}/preferences`, {
        method: 'PUT',
        body: { preferences, revision },
        outerSignal,
      })
    }

    /** Localize the cause of one request or section failure. */
    function errorDetail(t, error) {
      switch (error?.code) {
        case 'sample-failed': return t('errorSampleFailed')
        case 'timeout': return t('errorTimeout')
        case 'network': return t('errorNetwork')
        case 'unexpected': return t('errorUnexpected')
        case 'sample-busy': return t('errorBusy')
        case 'conflict': return t('settingsConflict')
        default: return t('errorUnknown')
      }
    }

    /** The footer descriptors for the current preferences and snapshot. */
    function footerMetricEntries(preferences, value) {
      if (preferences?.footer?.enabled === false) return []
      const ids = COMPACT_METRICS.filter(id =>
        preferences?.footer?.metrics?.includes(id)
        && preferences?.metrics?.includes(id))
      return ids.map(id => ({
        id,
        labelKey: metricLabelKey(id),
        percent: metricPercent(id, value),
      }))
    }

    /**
     * One shared polling store for the panel and the sidebar summary.
     * @param options - injectable request, interval, history limit, and document.
     * @returns a subscribeable store with reference-counted polling.
     */
    function createMetricsStore(options = {}) {
      const request = options.request ?? fetchSnapshot
      const intervalMs = Number.isFinite(options.intervalMs) ? options.intervalMs : POLL_MS
      const historyLimit = Number.isFinite(options.historyLimit) ? options.historyLimit : HISTORY_LIMIT
      const doc = options.document ?? (typeof document === 'undefined' ? undefined : document)

      let state = {
        status: 'loading',
        value: undefined,
        error: undefined,
        history: { cpu: [], memory: [] },
        updatedAt: 0,
      }
      const listeners = new Set()
      let inFlight
      let abort
      let timer
      let refs = 0
      let disposed = false

      /** Publish one immutable state object to every subscriber. */
      function publish(next) {
        state = next
        for (const listener of [...listeners]) listener()
      }

      /** Whether the page is hidden and polling should pause. */
      function hidden() {
        return doc?.visibilityState === 'hidden'
      }

      /** Stop the interval if one is running. */
      function clearTimer() {
        if (timer === undefined) return
        clearInterval(timer)
        timer = undefined
      }

      /** Start the interval if the store is subscribed and the page is visible. */
      function schedule() {
        if (timer !== undefined || refs === 0 || hidden() || disposed) return
        timer = setInterval(() => {
          if (!hidden()) void refresh()
        }, intervalMs)
        timer?.unref?.()
      }

      /** Resume or pause polling when the tab visibility changes. */
      function onVisibilityChange() {
        if (hidden()) {
          clearTimer()
          return
        }
        void refresh()
        schedule()
      }

      /** Read one sample, joining any collection already in flight. */
      function refresh() {
        if (disposed) return Promise.resolve(state)
        if (inFlight !== undefined) return inFlight
        const controller = new AbortController()
        abort = controller
        const task = (async () => {
          try {
            const value = await request(controller.signal)
            if (disposed || controller.signal.aborted) return state
            publish({
              status: 'ready',
              value,
              error: undefined,
              history: appendHistory(state.history, value, historyLimit),
              updatedAt: Date.now(),
            })
          } catch (error) {
            if (disposed || controller.signal.aborted) return state
            publish({
              ...state,
              status: state.value === undefined ? 'error' : 'stale',
              error: {
                code: typeof error?.code === 'string' ? error.code : 'unknown',
                message: messageOf(error),
              },
            })
          }
          return state
        })()
        inFlight = task
        const settle = () => {
          if (inFlight === task) {
            inFlight = undefined
            abort = undefined
          }
        }
        void task.then(settle, settle)
        return task
      }

      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        /** Start reference-counted polling. */
        start() {
          if (disposed) return
          refs += 1
          if (refs > 1) return
          doc?.addEventListener?.('visibilitychange', onVisibilityChange)
          if (!hidden()) {
            void refresh()
            schedule()
          }
        },
        /** Stop polling when the last subscriber unmounts. */
        stop() {
          if (disposed || refs === 0) return
          refs -= 1
          if (refs > 0) return
          doc?.removeEventListener?.('visibilitychange', onVisibilityChange)
          abort?.abort()
          abort = undefined
          inFlight = undefined
          clearTimer()
        },
        /** Force one immediate read; joins an in-flight refresh. */
        refresh,
        /** Release every timer, listener, and subscriber. */
        dispose() {
          disposed = true
          refs = 0
          abort?.abort()
          abort = undefined
          inFlight = undefined
          clearTimer()
          doc?.removeEventListener?.('visibilitychange', onVisibilityChange)
          listeners.clear()
        },
      }
    }

    /**
     * Preferences are loaded once per activation and written through the Host.
     * The mount catalog is fetched only when the settings drawer needs it.
     */
    function createPreferencesStore(options = {}) {
      const request = options.request ?? fetchPreferences
      const persist = options.save ?? savePreferences
      let state = {
        status: 'loading',
        preferences: defaultPreferences(),
        revision: 0,
        writable: true,
        mounts: [],
        autoMounts: [],
        mountsStatus: 'idle',
        warning: undefined,
        error: undefined,
      }
      const listeners = new Set()
      let inFlight
      let mountInFlight
      let disposed = false
      let writeEpoch = 0

      /** Publish one immutable preferences state. */
      function publish(next) {
        state = next
        for (const listener of [...listeners]) listener()
      }

      /** Apply a loaded document, ignoring an older revision than the current one. */
      function accept(value, { withMounts = false } = {}) {
        if (value === null || typeof value !== 'object') return
        const revision = Number.isInteger(value.revision) && value.revision >= 0 ? value.revision : state.revision
        if (state.status === 'ready' && revision < state.revision) return
        publish({
          ...state,
          status: 'ready',
          preferences: normalizeClientPreferences(value.preferences),
          revision,
          writable: value.writable !== false,
          mounts: withMounts && Array.isArray(value.mounts) ? value.mounts : state.mounts,
          autoMounts: withMounts && Array.isArray(value.autoMounts) ? value.autoMounts : state.autoMounts,
          mountsStatus: withMounts ? 'ready' : state.mountsStatus,
          warning: typeof value.warning === 'string' ? value.warning : state.warning,
          error: undefined,
        })
      }

      /** Load preferences; the mount catalog is omitted unless `withMounts` is set. */
      function load(force = false, { withMounts = false } = {}) {
        if (disposed) return Promise.resolve(state)
        if (!withMounts && !force && state.status === 'ready') return Promise.resolve(state)
        if (withMounts) {
          if (mountInFlight !== undefined) return mountInFlight
        } else if (inFlight !== undefined) {
          return inFlight
        }

        const epoch = writeEpoch
        if (withMounts) publish({ ...state, mountsStatus: 'loading' })
        const task = (async () => {
          try {
            const value = await request({ mounts: withMounts })
            if (disposed || epoch !== writeEpoch) return state
            accept(value, { withMounts })
          } catch (error) {
            if (disposed || epoch !== writeEpoch) return state
            if (withMounts) {
              publish({
                ...state,
                mountsStatus: 'error',
                mountsStatusError: {
                  code: typeof error?.code === 'string' ? error.code : 'unknown',
                  message: messageOf(error),
                },
              })
            } else {
              publish({
                ...state,
                status: 'error',
                error: {
                  code: typeof error?.code === 'string' ? error.code : 'unknown',
                  message: messageOf(error),
                },
              })
            }
          } finally {
            if (withMounts) mountInFlight = undefined
            else inFlight = undefined
          }
          return state
        })()
        if (withMounts) mountInFlight = task
        else inFlight = task
        return task
      }

      /** Fetch a fresh preferences document together with the mount catalog. */
      function loadWithMounts() {
        return load(true, { withMounts: true })
      }

      /** Save preferences; the caller keeps its draft on failure. */
      async function save(preferences, revision) {
        if (disposed) throw requestFailure('closed', 'preferences store is disposed')
        if (state.writable === false) throw requestFailure('read-only', 'preferences are read-only')
        const normalized = normalizeClientPreferences(preferences)
        writeEpoch += 1
        try {
          const value = await persist(normalized, revision)
          if (disposed) throw requestFailure('closed', 'preferences store is disposed')
          publish({
            ...state,
            status: 'ready',
            preferences: normalizeClientPreferences(value?.preferences ?? normalized),
            revision: Number.isInteger(value?.revision) ? value.revision : state.revision + 1,
            error: undefined,
          })
          return state
        } catch (error) {
          if (!disposed) {
            publish({
              ...state,
              error: {
                code: typeof error?.code === 'string' ? error.code : 'unknown',
                message: messageOf(error),
              },
            })
          }
          throw error
        }
      }

      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        load,
        loadWithMounts,
        save,
        dispose() {
          disposed = true
          listeners.clear()
        },
      }
    }

    /** Subscribe one component to the metrics store. */
    function useMetrics(store) {
      const [state, setState] = React.useState(store.getSnapshot)
      React.useEffect(() => {
        let mounted = true
        const sync = () => {
          if (mounted) setState(store.getSnapshot())
        }
        sync()
        const unsubscribe = store.subscribe(sync)
        store.start()
        return () => {
          mounted = false
          unsubscribe()
          store.stop()
        }
      }, [store])
      return state
    }

    /** Subscribe one component to the preferences store. */
    function usePreferences(store) {
      const [state, setState] = React.useState(store.getSnapshot)
      React.useEffect(() => {
        let mounted = true
        const sync = () => {
          if (mounted) setState(store.getSnapshot())
        }
        sync()
        const unsubscribe = store.subscribe(sync)
        void store.load()
        return () => {
          mounted = false
          unsubscribe()
        }
      }, [store])
      return state
    }

    /** Reload preferences when a snapshot reports a newer revision. */
    function usePreferencesRevisionSync(metricsState, preferencesState, preferencesStore, paused = false) {
      const revision = metricsState.value?.preferencesRevision
      React.useEffect(() => {
        if (paused || !Number.isInteger(revision)) return
        if (revision > preferencesState.revision) void preferencesStore.load(true)
      }, [revision, preferencesState.revision, paused, preferencesStore])
    }

    /** Draw one history sparkline. */
    function Sparkline({ values }) {
      const line = sparklinePath(values)
      return h('svg', {
        className: 'dshx-sm-spark',
        viewBox: '0 0 100 34',
        preserveAspectRatio: 'none',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', { className: 'dshx-sm-spark-area', d: `${line} L100 34 L0 34 Z` }),
      h('path', { className: 'dshx-sm-spark-line', d: line, vectorEffect: 'non-scaling-stroke' }),
      )
    }

    /** A speedometer glyph used by the sidebar entry and the summary. */
    function GaugeIcon({ size = 16 }) {
      return h('svg', {
        className: 'dshx-sm-icon',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M4 17a8 8 0 1 1 16 0' }),
      h('path', { d: 'M12 17l4.1-5.2' }),
      h('circle', { cx: 12, cy: 17, r: 1.35, fill: 'currentColor', stroke: 'none' }),
      )
    }

    /** The sidebar panel glyph. */
    function PanelIcon({ size }) {
      return h(GaugeIcon, { size })
    }

    /** A circular-arrow refresh glyph. */
    function RefreshIcon({ size = 14 }) {
      return h('svg', {
        className: 'dshx-sm-icon',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M20 12a8 8 0 1 1-2.34-5.66' }),
      h('path', { d: 'M20 4v4h-4' }),
      )
    }

    /** A sliders glyph for the customize action. */
    function SettingsIcon({ size = 14 }) {
      return h('svg', {
        className: 'dshx-sm-icon',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M4 7h10' }),
      h('path', { d: 'M18 7h2' }),
      h('circle', { cx: 16, cy: 7, r: 2 }),
      h('path', { d: 'M4 17h2' }),
      h('path', { d: 'M10 17h10' }),
      h('circle', { cx: 8, cy: 17, r: 2 }),
      )
    }

    /** One large CPU or memory card with its live history. */
    function MetricCard({ label, percent, summary, detail, history }) {
      return h('section', { className: 'dshx-sm-card', 'data-tone': toneFor(percent), 'aria-label': label },
        h('h2', { className: 'dshx-sm-card-title' }, label),
        h('div', { className: 'dshx-sm-value' },
          h('span', { className: 'dshx-sm-value-number' }, String(Math.round(clampPercent(percent)))),
          h('span', { className: 'dshx-sm-value-unit' }, '%'),
        ),
        h('p', { className: 'dshx-sm-card-summary' }, summary),
        history === undefined ? null : h(Sparkline, { values: history }),
        h('div', { className: 'dshx-sm-progress' },
          h('span', { style: { width: `${clampPercent(percent)}%` } }),
        ),
        detail === undefined ? null : h('div', { className: 'dshx-sm-card-detail' }, detail),
      )
    }

    /** One card for a disk mount selection. */
    function DiskCard({ t, mounts }) {
      const primary = worstMount(mounts)
      if (primary === undefined) {
        return h('section', { className: 'dshx-sm-card', 'aria-label': t('disk') },
          h('h2', { className: 'dshx-sm-card-title' }, t('disk')),
          h('p', { className: 'dshx-sm-card-summary is-empty' }, t('diskNoMounts')),
          h('p', { className: 'dshx-sm-empty' }, t('diskNoMountsHint')),
        )
      }
      const percent = mountPercent(primary)
      return h('section', { className: 'dshx-sm-card', 'data-tone': diskTone(percent), 'aria-label': t('disk') },
        h('h2', { className: 'dshx-sm-card-title' }, t('disk')),
        h('div', { className: 'dshx-sm-value' },
          h('span', { className: 'dshx-sm-value-number' }, String(Math.round(percent))),
          h('span', { className: 'dshx-sm-value-unit' }, '%'),
        ),
        h('p', { className: 'dshx-sm-card-summary' }, t('diskSummary', {
          path: primary.path,
          used: formatBytes(primary.used),
          total: formatBytes(primary.size),
        })),
        h('div', { className: 'dshx-sm-progress' },
          h('span', { style: { width: `${percent}%` } }),
        ),
        h('div', { className: 'dshx-sm-card-detail' },
          h('span', null, t('diskFreeLine', { free: formatBytes(primary.available) })),
          mounts.length > 1 ? h('span', null, t('mountsCount', { n: mounts.length })) : null,
        ),
      )
    }

    /** A card shown when one selected section has no data or failed. */
    function SectionErrorCard({ t, label, error, onRetry }) {
      return h('section', { className: 'dshx-sm-card', 'data-tone': 'critical', 'aria-label': label },
        h('h2', { className: 'dshx-sm-card-title' }, label),
        h('p', { className: 'dshx-sm-card-summary is-empty' }, t('sectionError')),
        h('p', { className: 'dshx-sm-error-message' }, errorDetail(t, error)),
        h('button', { type: 'button', className: 'dshx-sm-button', onClick: onRetry, style: { marginTop: '10px' } },
          h(RefreshIcon), t('retrySection')),
      )
    }

    /** A card shown while a selected section is still arriving. */
    function SectionLoadingCard({ t, label }) {
      return h('section', { className: 'dshx-sm-card', 'aria-label': label },
        h('h2', { className: 'dshx-sm-card-title' }, label),
        h('p', { className: 'dshx-sm-card-summary is-empty' }, t('loading')),
      )
    }

    /** The panel header with host identity, live state, customize, and refresh. */
    function Header({ t, state, onRefresh, busy, onSettings, preferences }) {
      const selected = preferences?.metrics ?? []
      const outcomes = selected.map(id => state.value?.sections?.[id] !== undefined
        ? 'ok'
        : state.value?.errors?.[id]?.code === 'sample-pending' ? 'pending' : 'error')
      const okCount = outcomes.filter(outcome => outcome === 'ok').length
      const problemCount = outcomes.filter(outcome => outcome !== 'ok').length
      const partial = okCount > 0 && problemCount > 0
      const tone = state.status === 'error' ? 'error'
        : state.status === 'stale' ? 'warn'
          : state.value === undefined ? 'idle'
            : okCount === 0 && outcomes.some(outcome => outcome === 'error') ? 'error'
              : okCount === 0 ? 'idle'
                : partial ? 'warn' : 'ok'
      const chip = tone === 'ok' ? t('statusLive')
        : partial ? t('statusPartial')
          : state.status === 'stale' ? t('statusStale')
            : tone === 'error' ? t('statusError') : t('statusLoading')
      const host = state.value?.host
      const hostLabel = host === undefined
        ? t('subtitle')
        : [host.hostname, host.distro, host.release].filter(part => typeof part === 'string' && part !== '').join(' · ')
      return h('header', { className: 'dshx-sm-topbar' },
        h('div', { className: 'dshx-sm-heading' },
          h('h1', { className: 'dshx-sm-title' }, t('title')),
          h('p', { className: 'dshx-sm-subtitle', title: hostLabel }, hostLabel),
        ),
        h('div', { className: 'dshx-sm-actions' },
          h('span', { className: 'dshx-sm-chip', 'data-tone': tone },
            h('span', { className: 'dshx-sm-chip-dot', 'aria-hidden': true }),
            chip,
          ),
          h('button', {
            type: 'button',
            className: 'dshx-sm-button',
            onClick: onSettings,
            title: t('customize'),
          }, h(SettingsIcon), t('customize')),
          h('button', {
            type: 'button',
            className: 'dshx-sm-button',
            onClick: onRefresh,
            disabled: busy,
            title: state.value === undefined ? t('retry') : t('refresh'),
          }, h(RefreshIcon), state.value === undefined ? t('retry') : t('refresh')),
        ),
      )
    }

    /** The panel body: cards for selected metrics, then details. */
    function Dashboard({ t, state, preferences, onRetry }) {
      const value = state.value
      const selected = preferences.metrics
      const host = value?.host ?? {}
      const system = [host.distro, host.release].filter(part => typeof part === 'string' && part !== '').join(' ')
      const cpu = sectionOf(value, 'cpu')
      const memory = sectionOf(value, 'memory')
      const disk = sectionOf(value, 'disk')
      const cards = []

      if (selected.includes('cpu')) {
        if (sectionErrorOf(value, 'cpu')?.code === 'sample-pending') {
          cards.push(h(SectionLoadingCard, { key: 'cpu', t, label: t('cpu') }))
        } else if (sectionErrorOf(value, 'cpu') !== undefined) {
          cards.push(h(SectionErrorCard, {
            key: 'cpu',
            t,
            label: t('cpu'),
            error: sectionErrorOf(value, 'cpu'),
            onRetry,
          }))
        } else if (cpu !== undefined) {
          const coreCount = Array.isArray(cpu.perCore) && cpu.perCore.length > 0 ? cpu.perCore.length : number(cpu.cores)
          cards.push(h(MetricCard, {
            key: 'cpu',
            label: t('cpu'),
            percent: cpu.load?.total,
            summary: t('coresSubline', {
              cores: coreCount,
              speed: trimDecimal(number(cpu.speedGHz).toFixed(1)),
            }),
            history: state.history.cpu,
            detail: [
              h('span', { key: 'user' }, `${t('cpuUser')} ${Math.round(number(cpu.load?.user))}%`),
              h('span', { key: 'system' }, `${t('cpuSystem')} ${Math.round(number(cpu.load?.system))}%`),
              h('span', { key: 'idle' }, `${t('cpuIdle')} ${Math.round(number(cpu.load?.idle))}%`),
            ],
          }))
        } else {
          cards.push(h(SectionLoadingCard, { key: 'cpu', t, label: t('cpu') }))
        }
      }

      if (selected.includes('memory')) {
        if (sectionErrorOf(value, 'memory')?.code === 'sample-pending') {
          cards.push(h(SectionLoadingCard, { key: 'memory', t, label: t('memory') }))
        } else if (sectionErrorOf(value, 'memory') !== undefined) {
          cards.push(h(SectionErrorCard, {
            key: 'memory',
            t,
            label: t('memory'),
            error: sectionErrorOf(value, 'memory'),
            onRetry,
          }))
        } else if (memory !== undefined) {
          const percent = memoryPercent(memory)
          const cached = Math.max(number(memory.cache), number(memory.cached))
          cards.push(h(MetricCard, {
            key: 'memory',
            label: t('memory'),
            percent,
            summary: `${formatBytes(usedBytes(memory))} / ${formatBytes(memory.total)}`,
            history: state.history.memory,
            detail: [
              h('span', { key: 'available' }, `${t('available')} ${formatBytes(memory.available)}`),
              h('span', { key: 'cached' }, `${t('cached')} ${formatBytes(cached)}`),
            ],
          }))
        } else {
          cards.push(h(SectionLoadingCard, { key: 'memory', t, label: t('memory') }))
        }
      }

      if (selected.includes('disk')) {
        if (sectionErrorOf(value, 'disk')?.code === 'sample-pending') {
          cards.push(h(SectionLoadingCard, { key: 'disk', t, label: t('disk') }))
        } else if (sectionErrorOf(value, 'disk') !== undefined) {
          cards.push(h(SectionErrorCard, {
            key: 'disk',
            t,
            label: t('disk'),
            error: sectionErrorOf(value, 'disk'),
            onRetry,
          }))
        } else if (disk !== undefined) {
          cards.push(h(DiskCard, { key: 'disk', t, mounts: Array.isArray(disk.mounts) ? disk.mounts : [] }))
        } else {
          cards.push(h(SectionLoadingCard, { key: 'disk', t, label: t('disk') }))
        }
      }

      const coreCount = Array.isArray(cpu?.perCore) && cpu.perCore.length > 0 ? cpu.perCore.length : number(cpu?.cores)
      const load = number(cpu?.load?.average)
      const loadPercent = coreCount > 0 ? clampPercent((load / coreCount) * 100) : 0
      const memoryPercentValue = memory === undefined ? 0 : memoryPercent(memory)
      const cached = Math.max(number(memory?.cache), number(memory?.cached))
      const swapTotal = number(memory?.swapTotal)
      const diskMounts = Array.isArray(disk?.mounts) ? disk.mounts : []

      return h('div', { className: 'dshx-sm-content' },
        state.error === undefined || state.status !== 'stale'
          ? null
          : h('div', { className: 'dshx-sm-notice', role: 'status' }, t('staleNotice')),

        cards.length > 0 ? h('div', { className: 'dshx-sm-grid' }, cards) : null,

        cpu === undefined ? null : h('div', { className: 'dshx-sm-facts' },
          h('section', { className: 'dshx-sm-fact' },
            h('div', { className: 'dshx-sm-fact-label' }, t('load')),
            h('div', { className: 'dshx-sm-fact-value' }, load.toFixed(2)),
            h('div', { className: 'dshx-sm-fact-sub' }, t('loadCores', {
              percent: Math.round(loadPercent),
              cores: coreCount,
            })),
          ),
          h('section', { className: 'dshx-sm-fact' },
            h('div', { className: 'dshx-sm-fact-label' }, t('uptime')),
            h('div', { className: 'dshx-sm-fact-value' }, formatUptime(host.uptimeSeconds, t)),
            h('div', { className: 'dshx-sm-fact-sub' }, [host.hostname, host.arch].filter(Boolean).join(' · ')),
          ),
        ),

        cpu === undefined ? null : h('section', { className: 'dshx-sm-section' },
          h('div', { className: 'dshx-sm-section-head' },
            h('h2', { className: 'dshx-sm-section-title' }, t('cores')),
            h('span', { className: 'dshx-sm-section-note' }, t('coreCount', { n: coreCount })),
          ),
          h('div', { className: 'dshx-sm-cores' },
            (cpu?.perCore ?? []).map((core, index) => {
              const corePercent = clampPercent(core?.total)
              return h('div', {
                key: index,
                className: 'dshx-sm-core',
                'data-tone': toneFor(corePercent),
                title: `${t('coreTitle', { index: index + 1 })} · ${Math.round(corePercent)}%`,
              },
              h('span', null, t('coreShort', { index: index + 1 })),
              h('span', { className: 'dshx-sm-core-bar' },
                h('span', { style: { width: `${corePercent}%` } }),
              ),
              h('span', null, `${Math.round(corePercent)}%`),
              )
            }),
          ),
        ),

        memory === undefined ? null : h('section', { className: 'dshx-sm-section' },
          h('div', { className: 'dshx-sm-section-head' },
            h('h2', { className: 'dshx-sm-section-title' }, t('memoryDetails')),
            h('span', { className: 'dshx-sm-section-note' }, `${formatBytes(usedBytes(memory))} / ${formatBytes(memory.total)}`),
          ),
          h('div', { className: 'dshx-sm-row-head' },
            h('span', null, t('inUse')),
            h('span', null, `${Math.round(memoryPercentValue)}%`),
          ),
          h('div', { className: 'dshx-sm-memory-bar' },
            h('span', { style: { width: `${memoryPercentValue}%` } }),
          ),
          h('div', { className: 'dshx-sm-rows' },
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('available')),
              h('span', { className: 'dshx-sm-row-value' }, formatBytes(memory.available)),
            ),
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('cached')),
              h('span', { className: 'dshx-sm-row-value' }, formatBytes(cached)),
            ),
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('buffers')),
              h('span', { className: 'dshx-sm-row-value' }, formatBytes(memory.buffers)),
            ),
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('swap')),
              h('span', { className: 'dshx-sm-row-value' }, swapTotal <= 0
                ? t('none')
                : `${formatBytes(memory.swapUsed)} / ${formatBytes(swapTotal)}`),
            ),
          ),
        ),

        disk === undefined ? null : h('section', { className: 'dshx-sm-section' },
          h('div', { className: 'dshx-sm-section-head' },
            h('h2', { className: 'dshx-sm-section-title' }, t('diskMounts')),
            h('span', { className: 'dshx-sm-section-note' }, t('mountsCount', { n: diskMounts.length })),
          ),
          diskMounts.length === 0
            ? h('div', { className: 'dshx-sm-empty' },
              h('div', null, t('diskNoMounts')),
              h('div', null, t('diskNoMountsHint')),
            )
            : h('div', { className: 'dshx-sm-disk-list' },
              diskMounts.map((mount, index) => {
                const percent = mountPercent(mount)
                return h('div', {
                  key: `${mount?.path ?? 'mount'}-${index}`,
                  className: 'dshx-sm-disk-row',
                  'data-tone': diskTone(percent),
                },
                h('div', { className: 'dshx-sm-disk-head' },
                  h('span', { className: 'dshx-sm-disk-path', title: mount?.path }, mount?.path ?? '—'),
                  mount?.kind === 'network'
                    ? h('span', { className: 'dshx-sm-badge' }, t('diskNetwork'))
                    : null,
                ),
                h('div', { className: 'dshx-sm-disk-meta' },
                  h('span', null, `${t('diskUsed')} ${formatBytes(mount?.used)} / ${formatBytes(mount?.size)}`),
                  h('span', null, `${Math.round(percent)}%`),
                ),
                h('div', { className: 'dshx-sm-disk-bar' },
                  h('span', { style: { width: `${percent}%` } }),
                ),
                h('div', { className: 'dshx-sm-disk-meta' },
                  h('span', null, t('diskFreeLine', { free: formatBytes(mount?.available) })),
                  h('span', null, mount?.type ?? ''),
                ),
                )
              }),
            ),
        ),

        h('section', { className: 'dshx-sm-section' },
          h('div', { className: 'dshx-sm-section-head' },
            h('h2', { className: 'dshx-sm-section-title' }, t('host')),
          ),
          h('div', { className: 'dshx-sm-rows' },
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('hostname')),
              h('span', { className: 'dshx-sm-row-value' }, host.hostname || '—'),
            ),
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('system')),
              h('span', { className: 'dshx-sm-row-value' }, system || host.platform || '—'),
            ),
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('kernel')),
              h('span', { className: 'dshx-sm-row-value' }, host.kernel || '—'),
            ),
            h('div', { className: 'dshx-sm-row' },
              h('span', { className: 'dshx-sm-row-label' }, t('arch')),
              h('span', { className: 'dshx-sm-row-value' }, host.arch || '—'),
            ),
          ),
        ),
      )
    }

    /** A check row for one metric. */
    function MetricOption({ t, id, checked, onToggle }) {
      const labelKey = id === 'cpu' ? 'cpu' : id === 'memory' ? 'memory' : 'disk'
      const descKey = id === 'cpu' ? 'metricCpuDesc' : id === 'memory' ? 'metricMemoryDesc' : 'metricDiskDesc'
      return h('label', { className: 'dshx-sm-option' },
        h('input', {
          type: 'checkbox',
          checked,
          onChange: event => onToggle(id, event.target.checked),
        }),
        h('span', { className: 'dshx-sm-option-main' },
          h('span', { className: 'dshx-sm-option-title' }, t(labelKey)),
          h('span', { className: 'dshx-sm-option-desc' }, t(descKey)),
        ),
      )
    }

    /** The settings drawer; it owns its draft until Save. */
    function SettingsDrawer({
      t,
      preferencesState,
      onClose,
      onSave,
      onReload,
    }) {
      const [draft, setDraft] = React.useState(() => normalizeClientPreferences(preferencesState.preferences, { draft: true }))
      const [saving, setSaving] = React.useState(false)
      const [error, setError] = React.useState(undefined)
      const closeRef = React.useRef(null)
      const drawerRef = React.useRef(null)
      const baseRevision = React.useRef(preferencesState.revision)

      React.useEffect(() => {
        closeRef.current?.focus?.()
      }, [])

      React.useEffect(() => {
        const onKey = event => {
          if (event.key === 'Escape') {
            if (!saving) onClose()
            return
          }
          if (event.key !== 'Tab') return
          const root = drawerRef.current
          if (root === null) return
          const focusable = [...root.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          )].filter(element => element.offsetParent !== null)
          if (focusable.length === 0) return
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [onClose, saving])

      const update = next => setDraft(current => normalizeClientPreferences({ ...current, ...next }, { draft: true }))
      const setMounts = mounts => setDraft(current => ({
        ...current,
        disk: { mounts },
      }))
      const isCustom = draft.disk.mounts !== 'auto'
      const selectedMounts = Array.isArray(draft.disk.mounts) ? draft.disk.mounts : []
      const mounts = Array.isArray(preferencesState.mounts) ? preferencesState.mounts : []
      const sortedMounts = [...mounts].sort((left, right) => {
        if (left?.isRoot !== right?.isRoot) return left?.isRoot ? -1 : 1
        if (left?.kind !== right?.kind) return left?.kind === 'local' ? -1 : 1
        return String(left?.path ?? '').localeCompare(String(right?.path ?? ''))
      })
      const selectedCompact = COMPACT_METRICS.filter(id => draft.metrics.includes(id))
      const footerEnabled = draft.footer.enabled
      const footerSelected = COMPACT_METRICS.filter(id => draft.footer.metrics.includes(id))

      const toggleMetric = (id, checked) => {
        setDraft(current => {
          const metrics = checked
            ? METRIC_IDS.filter(metric => current.metrics.includes(metric) || metric === id)
            : current.metrics.filter(metric => metric !== id)
          if (metrics.length === 0) return current
          let footerMetrics = current.footer.metrics.filter(metric => metrics.includes(metric))
          if (current.footer.enabled && footerMetrics.length === 0) {
            footerMetrics = COMPACT_METRICS.filter(metric => metrics.includes(metric)).slice(0, 2)
          }
          return normalizeClientPreferences({
            ...current,
            metrics,
            footer: { enabled: current.footer.enabled, metrics: footerMetrics },
          }, { draft: true })
        })
      }

      const toggleFooterMetric = id => {
        setDraft(current => {
          if (!current.footer.enabled) return current
          const selected = current.footer.metrics.includes(id)
          if (!selected && current.footer.metrics.length >= 2) return current
          const metrics = selected
            ? current.footer.metrics.filter(metric => metric !== id)
            : COMPACT_METRICS.filter(metric => current.footer.metrics.includes(metric) || metric === id)
          return normalizeClientPreferences({
            ...current,
            footer: { enabled: true, metrics },
          }, { draft: true })
        })
      }

      const chooseAuto = () => setMounts('auto')
      const chooseCustom = () => {
        if (isCustom) return
        const automatic = Array.isArray(preferencesState.autoMounts) && preferencesState.autoMounts.length > 0
          ? preferencesState.autoMounts
          : sortedMounts.filter(mount => mount?.isRoot).map(mount => mount.path)
        setMounts([...automatic])
      }
      const toggleMount = path => {
        if (!isCustom) return
        setMounts(selectedMounts.includes(path)
          ? selectedMounts.filter(candidate => candidate !== path)
          : [...selectedMounts, path].slice(0, 16))
      }

      const reset = () => setDraft(normalizeClientPreferences(defaultPreferences(), { draft: true }))
      const save = async () => {
        const normalized = normalizeClientPreferences(draft, { draft: true })
        if (normalized.metrics.length === 0) {
          setError(t('noMetrics'))
          return
        }
        if (normalized.metrics.includes('disk') && normalized.disk.mounts !== 'auto' && normalized.disk.mounts.length === 0) {
          setError(t('customMountsRequired'))
          return
        }
        if (normalized.footer.enabled && normalized.footer.metrics.length === 0) {
          setError(t('footerMetricsRequired'))
          return
        }
        setSaving(true)
        setError(undefined)
        try {
          await onSave(normalized, baseRevision.current)
          onClose()
        } catch (failure) {
          setError(failure?.code === 'conflict'
            ? t('settingsConflict')
            : failure?.code === 'preferences-busy' || failure?.code === 'busy'
              ? t('settingsBusy')
              : t('saveFailed', { reason: messageOf(failure) }))
        } finally {
          setSaving(false)
        }
      }

      return h('div', { className: 'dshx-sm-overlay' },
        h('div', {
          ref: drawerRef,
          className: 'dshx-sm-drawer',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'dshx-sm-settings-title',
          onClick: event => event.stopPropagation(),
        },
        h('div', { className: 'dshx-sm-drawer-head' },
          h('div', { style: { flex: 1 } },
            h('h2', { className: 'dshx-sm-drawer-title', id: 'dshx-sm-settings-title' }, t('settingsTitle')),
            h('p', { className: 'dshx-sm-drawer-intro' }, t('settingsIntro')),
          ),
          h('button', {
            ref: closeRef,
            type: 'button',
            className: 'dshx-sm-button dshx-sm-close',
            onClick: onClose,
            disabled: saving,
            title: t('settingsClose'),
            'aria-label': t('settingsClose'),
          }, '×'),
        ),
        h('div', { className: 'dshx-sm-drawer-body' },
          preferencesState.status === 'loading'
            ? h('p', { className: 'dshx-sm-empty' }, t('settingsLoading'))
            : null,
          preferencesState.status === 'error'
            ? h('div', null,
              h('p', { className: 'dshx-sm-readonly' }, t('settingsLoadError')),
              h('button', { type: 'button', className: 'dshx-sm-inline-link', onClick: onReload }, t('retry')),
            )
            : null,
          preferencesState.writable === false
            ? h('p', { className: 'dshx-sm-readonly' }, t('settingsUnavailable'))
            : null,
          error === undefined ? null : h('p', { className: 'dshx-sm-inline-error', role: 'alert' }, error),

          h('fieldset', { className: 'dshx-sm-settings-group' },
            h('legend', { className: 'dshx-sm-settings-legend' }, t('metricsGroup')),
            METRIC_IDS.map(id => h(MetricOption, {
              key: id,
              t,
              id,
              checked: draft.metrics.includes(id),
              onToggle: toggleMetric,
            })),
            h('p', { className: 'dshx-sm-settings-hint' }, t('metricsHint')),
          ),

          draft.metrics.includes('disk')
            ? h('fieldset', { className: 'dshx-sm-settings-group' },
              h('legend', { className: 'dshx-sm-settings-legend' }, t('diskOptions')),
              h('label', { className: 'dshx-sm-choice' },
                h('input', {
                  type: 'radio',
                  name: 'dshx-sm-mount-mode',
                  checked: !isCustom,
                  onChange: chooseAuto,
                }),
                h('span', null,
                  h('span', { className: 'dshx-sm-option-title' }, t('mountAuto')),
                  h('span', { className: 'dshx-sm-option-desc' }, t('mountAutoHint')),
                ),
              ),
              h('label', { className: 'dshx-sm-choice' },
                h('input', {
                  type: 'radio',
                  name: 'dshx-sm-mount-mode',
                  checked: isCustom,
                  onChange: chooseCustom,
                }),
                h('span', null,
                  h('span', { className: 'dshx-sm-option-title' }, t('mountCustom')),
                  h('span', { className: 'dshx-sm-option-desc' }, t('mountCustomHint')),
                ),
              ),
              isCustom
                ? h('div', null,
                  h('div', { className: 'dshx-sm-chip-row' },
                    h('button', {
                      type: 'button',
                      className: 'dshx-sm-inline-link',
                      onClick: () => {
                        const automatic = Array.isArray(preferencesState.autoMounts) && preferencesState.autoMounts.length > 0
                          ? preferencesState.autoMounts
                          : sortedMounts.filter(mount => mount?.kind === 'local').map(mount => mount.path)
                        setMounts([...automatic])
                      },
                    }, t('mountSelectLocal')),
                    h('button', {
                      type: 'button',
                      className: 'dshx-sm-inline-link',
                      onClick: () => {
                        const root = sortedMounts.find(mount => mount?.isRoot)?.path
                        setMounts(root === undefined ? [] : [root])
                      },
                    }, t('mountRootOnly')),
                  ),
                  preferencesState.mountsStatus === 'loading' || preferencesState.mountsStatus === 'idle'
                    ? h('p', { className: 'dshx-sm-empty' }, t('mountsLoading'))
                    : preferencesState.mountsStatus === 'error'
                      ? h('div', null,
                        h('p', { className: 'dshx-sm-readonly' }, t('mountsError')),
                        h('button', { type: 'button', className: 'dshx-sm-inline-link', onClick: onReload }, t('retry')),
                      )
                      : sortedMounts.length === 0
                        ? h('p', { className: 'dshx-sm-empty' }, t('mountEmpty'))
                        : h('div', { className: 'dshx-sm-mount-list' },
                      sortedMounts.map(mount => {
                        const percent = mountPercent(mount)
                        const path = String(mount?.path ?? '')
                        return h('label', { key: path, className: 'dshx-sm-mount-option' },
                          h('input', {
                            type: 'checkbox',
                            checked: selectedMounts.includes(path),
                            onChange: () => toggleMount(path),
                          }),
                          h('span', { className: 'dshx-sm-mount-main' },
                            h('span', { className: 'dshx-sm-mount-line' },
                              h('span', { className: 'dshx-sm-mount-path', title: path }, path),
                              mount?.kind === 'network' ? h('span', { className: 'dshx-sm-badge' }, t('diskNetwork')) : null,
                            ),
                            h('span', { className: 'dshx-sm-mount-bar' },
                              h('span', { style: { width: `${percent}%` } }),
                            ),
                            h('span', { className: 'dshx-sm-mount-meta' },
                              `${Math.round(percent)}% · ${formatBytes(mount?.available)} ${t('diskFree')} · ${mount?.type ?? ''}`),
                          ),
                        )
                        }),
                      ),
                  mounts.some(mount => mount?.kind === 'network')
                    ? h('p', { className: 'dshx-sm-settings-hint' }, t('mountNetworkNote'))
                    : null,
                )
                : null,
            )
            : null,

          h('fieldset', { className: 'dshx-sm-settings-group' },
            h('legend', { className: 'dshx-sm-settings-legend' }, t('footerGroup')),
            h('label', { className: 'dshx-sm-option' },
              h('input', {
                type: 'checkbox',
                checked: footerEnabled,
                onChange: event => update({ footer: { enabled: event.target.checked, metrics: draft.footer.metrics } }),
              }),
              h('span', { className: 'dshx-sm-option-main' },
                h('span', { className: 'dshx-sm-option-title' }, t('footerEnabled')),
              ),
            ),
            footerEnabled
              ? h('div', null,
                h('div', { className: 'dshx-sm-chip-row' },
                  selectedCompact.map(id => {
                    const selected = footerSelected.includes(id)
                    const atLimit = !selected && footerSelected.length >= 2
                    return h('button', {
                      key: id,
                      type: 'button',
                      className: 'dshx-sm-chip-button',
                      'aria-pressed': selected ? 'true' : 'false',
                      disabled: atLimit,
                      onClick: () => toggleFooterMetric(id),
                    }, t(metricLabelKey(id)))
                  }),
                ),
                h('p', { className: 'dshx-sm-settings-hint' }, t('footerHint')),
              )
              : null,
          ),
        ),
        h('div', { className: 'dshx-sm-drawer-actions' },
          h('button', { type: 'button', className: 'dshx-sm-inline-link', onClick: reset }, t('resetDefaults')),
          h('span'),
          h('button', { type: 'button', className: 'dshx-sm-button', onClick: onClose, disabled: saving }, t('cancel')),
          h('button', {
            type: 'button',
            className: 'dshx-sm-button',
            onClick: save,
            disabled: saving || preferencesState.status !== 'ready' || preferencesState.writable === false,
          }, saving ? t('saving') : t('save')),
        ),
        ),
      )
    }

    /** The full panel page, including loading and first-load failure states. */
    function SystemMonitorPage({ t, metricsStore, preferencesStore }) {
      const state = useMetrics(metricsStore)
      const preferencesState = usePreferences(preferencesStore)
      const [busy, setBusy] = React.useState(false)
      const [settingsOpen, setSettingsOpen] = React.useState(false)
      const preferences = preferencesState.preferences ?? defaultPreferences()
      usePreferencesRevisionSync(state, preferencesState, preferencesStore, settingsOpen)

      const onRefresh = React.useCallback(() => {
        setBusy(true)
        void metricsStore.refresh().finally(() => setBusy(false))
      }, [metricsStore])

      const onSave = React.useCallback(async (next, revision) => {
        await preferencesStore.save(next, revision)
        void metricsStore.refresh()
      }, [metricsStore, preferencesStore])

      const openSettings = React.useCallback(async () => {
        // Read the current revision before capturing the edit session. The
        // mount catalog is a separate, potentially slow request.
        await preferencesStore.load(true)
        setSettingsOpen(true)
        void preferencesStore.loadWithMounts()
      }, [preferencesStore])

      const closeSettings = React.useCallback(() => setSettingsOpen(false), [])

      return h('div', { className: 'dshx-sm-page' },
        h('style', null, style),
        h(Header, {
          t,
          state,
          preferences,
          onRefresh,
          busy,
          onSettings: openSettings,
        }),
        state.status === 'loading'
          ? h('div', { className: 'dshx-sm-loading', role: 'status' },
            h('span', { className: 'dshx-sm-loading-dot', 'aria-hidden': true }),
            t('loading'),
          )
          : state.status === 'error'
            ? h('div', { className: 'dshx-sm-error', role: 'alert' },
              h('h2', { className: 'dshx-sm-error-title' }, t('errorTitle')),
              h('p', { className: 'dshx-sm-error-body' }, t('errorBody')),
              h('p', { className: 'dshx-sm-error-message' }, errorDetail(t, state.error)),
              state.error?.code === undefined
                ? null
                : h('p', { className: 'dshx-sm-error-code' }, t('errorCode', { code: state.error.code })),
              h('button', {
                type: 'button',
                className: 'dshx-sm-button',
                onClick: onRefresh,
                disabled: busy,
              }, h(RefreshIcon), t('retry')),
            )
            : h(Dashboard, { t, state, preferences, onRetry: onRefresh }),
        h('footer', { className: 'dshx-sm-foot' },
          h('span', null, Number.isFinite(state.value?.sampledAt)
            ? t('updatedAt', { time: formatClock(state.value.sampledAt) })
            : t('loading')),
          h('span', null, t('interval', { seconds: Math.round(POLL_MS / 1000) })),
          h('span', null, t('source')),
        ),
        settingsOpen
          ? h(SettingsDrawer, {
            t,
            preferencesState,
            onClose: closeSettings,
            onSave,
            onReload: () => { void preferencesStore.loadWithMounts() },
          })
          : null,
      )
    }

    /** The footer shell: it subscribes to preferences, not metrics, when hidden. */
    function FooterGlance({ t, wide, open, metricsStore, preferencesStore }) {
      const preferencesState = usePreferences(preferencesStore)
      const preferences = preferencesState.preferences ?? defaultPreferences()
      if (preferences.footer.enabled === false || preferences.footer.metrics.length === 0) return null
      return h(FooterLive, {
        t,
        wide,
        open,
        metricsStore,
        preferencesStore,
        preferences,
        preferencesState,
      })
    }

    /** The live footer; mounted only while the summary is enabled. */
    function FooterLive({ t, wide, open, metricsStore, preferencesStore, preferences, preferencesState }) {
      const state = useMetrics(metricsStore)
      usePreferencesRevisionSync(state, preferencesState, preferencesStore)
      const value = state.value
      const entries = footerMetricEntries(preferences, value)

      const hidden = preferences.metrics.filter(id => !preferences.footer.metrics.includes(id))
      const alerts = hidden.filter(id => (id === 'disk' ? diskTone(metricPercent(id, value)) : toneFor(metricPercent(id, value))) === 'critical')
      const hasData = entries.some(entry => entry.percent !== undefined)
      const detail = entries
        .map(entry => `${t(entry.labelKey)} ${entry.percent === undefined ? '—' : `${Math.round(entry.percent)}%`}`)
        .join(t('listSeparator'))
      let summary = state.status === 'loading'
        ? t('footerLoading')
        : state.status === 'error' || !hasData
          ? t('footerError')
          : state.status === 'stale'
            ? t('footerStaleOpen', { detail })
            : t('footerSummaryOpen', { detail })
      if (alerts.length > 0) {
        summary += ` ${t('footerAlertSuffix', {
          metrics: alerts.map(metricLabelKey).map(key => t(key)).join(t('listSeparator')),
        })}`
      }
      const entryTones = entries.map(entry =>
        entry.id === 'disk' ? diskTone(entry.percent) : toneFor(entry.percent))
      const highestTone = entryTones.includes('critical') ? 'critical'
        : entryTones.includes('warn') ? 'warn' : 'normal'
      const tone = state.status === 'error' ? 'critical'
        : state.status === 'loading' ? 'normal'
          : !hasData ? 'critical'
            : state.status === 'stale' || alerts.length > 0 ? 'warn'
              : highestTone

      const stats = entries.map(entry => h('span', { key: entry.id, className: 'dshx-sm-glance-stat' },
        h('span', { className: 'dshx-sm-glance-label' }, t(entry.labelKey)),
        h('span', { className: 'dshx-sm-glance-meter' },
          h('span', { style: { width: `${entry.percent ?? 0}%` } }),
        ),
        h('span', { className: 'dshx-sm-glance-value' }, entry.percent === undefined ? '—' : `${Math.round(entry.percent)}%`),
      ))

      const button = !wide
        ? h('button', {
          type: 'button',
          className: 'dshx-sm-glance dshx-sm-glance-rail',
          onClick: open,
          title: summary,
          'aria-label': summary,
          'data-tone': tone,
        },
        h('span', { className: 'dshx-sm-glance-rail-bars', 'aria-hidden': true },
          entries.map(entry => h('span', { key: entry.id },
            h('span', { style: { width: `${entry.percent ?? 0}%` } }),
          )),
        ),
        alerts.length > 0 ? h('span', { className: 'dshx-sm-glance-alert', 'aria-hidden': true }) : null,
        )
        : h('button', {
          type: 'button',
          className: 'dshx-sm-glance',
          onClick: open,
          title: summary,
          'aria-label': summary,
          'data-tone': tone,
        },
        h(GaugeIcon, { size: 16 }),
        stats,
        alerts.length > 0 ? h('span', { className: 'dshx-sm-glance-alert', 'aria-hidden': true }) : null,
        )

      // The footer is mounted on every page, so it also owns a stylesheet for
      // the glance while the main panel is closed (and its own style tag gone).
      return h(React.Fragment, null, h('style', null, style), button)
    }

    /** Register the sidebar entry, the panel page, and the live summary. */
    function apply(ctx) {
      // Each activation owns its stores: a later reactivation must not inherit
      // a disposed store from a previous activation.
      const metricsStore = createMetricsStore()
      const preferencesStore = createPreferencesStore()
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'system-monitor: dictionaries')
      ctx.effect(() => () => metricsStore.dispose(), 'system-monitor: metrics store')
      ctx.effect(() => () => preferencesStore.dispose(), 'system-monitor: preferences store')
      const t = ctx.locale.bind(NS)

      ctx.slots.inject('main', () => {
        function PanelEntry(props) {
          return h(SystemMonitorPage, { ...props, metricsStore, preferencesStore })
        }
        return ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, PanelEntry)
      })

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 30,
        label: () => t('title'),
        locale: NS,
      }, PanelIcon))

      ctx.slots.inject('sidebar.footer.action', () => {
        let warned = false
        // A later DSH may not register the panel this summary opens; keep the
        // click harmless instead of throwing out of the event handler.
        const open = () => {
          try {
            ctx.layout.selectPanel(PANEL_ID)
          } catch (error) {
            if (warned) return
            warned = true
            console.warn(`system-monitor: cannot open the main panel: ${String(error)}`)
          }
        }
        function FooterEntry(props) {
          return h(FooterGlance, { ...props, metricsStore, preferencesStore, open })
        }
        return ctx.slots.register({
          name: 'sidebar.footer.action',
          id: PANEL_ID,
          order: 10,
          label: () => t('title'),
          locale: NS,
        }, FooterEntry)
      })
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply,
      internals: {
        appendHistory,
        clampPercent,
        createMetricsStore,
        createPreferencesStore,
        defaultPreferences,
        footerMetricEntries,
        formatBytes,
        formatUptime,
        memoryPercent,
        diskTone,
        metricPercent,
        mountPercent,
        worstMount,
        normalizeClientPreferences,
        sparklinePath,
        toneFor,
        usedBytes,
      },
    }
  },
})
