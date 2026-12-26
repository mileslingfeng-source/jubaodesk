import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Download,
  Monitor,
  Globe,
  Cpu,
  HardDrive,
  ArrowDownToLine,
  ArrowUpFromLine,
  ShieldCheck,
  ShieldAlert,
  Activity,
} from 'lucide-react';
import { AdminPagination, type AdminPaginationMeta } from './AdminPagination';

type ApiFn = (path: string, opts?: RequestInit) => Promise<any>;

function fmtBytes(n: number): string {
  if (!n || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let v = n;
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024;
    idx += 1;
  }
  return `${v.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

/** 1. Growth & Visitor Tracking Data Center (Visits / Downloads / Installs nested sub-tabs) */
export function GrowthAnalyticsPanel({ api }: { api: ApiFn }) {
  const [sub, setSub] = useState<'visits' | 'downloads' | 'installs'>('visits');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [rows, setRows] = useState<any[]>([]);
  const [meta, setMeta] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });

  const load = useCallback(async () => {
    const endpoint =
      sub === 'visits'
        ? `/api/v1/admin/analytics/visits?q=${encodeURIComponent(q)}&page=${page}&pageSize=${pageSize}`
        : sub === 'downloads'
          ? `/api/v1/admin/analytics/downloads?page=${page}&pageSize=${pageSize}`
          : `/api/v1/admin/analytics/installs?page=${page}&pageSize=${pageSize}`;
    const res = await api(endpoint);
    if (sub === 'visits' && res?.visits) setRows(res.visits);
    if (sub === 'downloads' && res?.downloads) setRows(res.downloads);
    if (sub === 'installs' && res?.installs) setRows(res.installs);
    if (res?.pagination) setMeta(res.pagination);
  }, [api, sub, q, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold">
          {[
            { k: 'visits', l: '访客访问明细 (PV/UV)', icon: Globe },
            { k: 'downloads', l: '安装包下载量', icon: Download },
            { k: 'installs', l: '客户端装机量 (唯一设备)', icon: Monitor },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.k}
                onClick={() => {
                  setRows([]);
                  setSub(t.k as 'visits' | 'downloads' | 'installs');
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-colors ${
                  sub === t.k ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.l}
              </button>
            );
          })}
        </div>

        {sub === 'visits' && (
          <div className="relative w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="搜索访客 IP / 国家城市 / 系统"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-3.5 pl-10 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          {sub === 'visits' && (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">访问时间</th>
                  <th className="px-5 py-3.5 font-semibold">访客 IP</th>
                  <th className="px-5 py-3.5 font-semibold">国家 / 省市</th>
                  <th className="px-5 py-3.5 font-semibold">设备 / 系统 / 浏览器</th>
                  <th className="px-5 py-3.5 font-semibold">访问路径</th>
                  <th className="px-5 py-3.5 font-semibold">流量来源 (Referrer)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">暂无访客记录</td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="hover:bg-blue-50/40">
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">{new Date(r.created_at).toLocaleString('zh-CN')}</td>
                      <td className="px-5 py-3.5 font-mono font-semibold text-blue-600">{r.ip}</td>
                      <td className="px-5 py-3.5 text-slate-700">{r.country}{r.city ? ` · ${r.city}` : ''}</td>
                      <td className="px-5 py-3.5 text-slate-600">{r.device_type} · {r.os_name} · {r.browser}</td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">{r.path}</td>
                      <td className="max-w-[200px] truncate px-5 py-3.5 text-slate-500">{r.referrer || '直接访问'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {sub === 'downloads' && (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">下载时间</th>
                  <th className="px-5 py-3.5 font-semibold">文件与版本</th>
                  <th className="px-5 py-3.5 font-semibold">下载者 IP</th>
                  <th className="px-5 py-3.5 font-semibold">国家 / 城市</th>
                  <th className="px-5 py-3.5 font-semibold">系统</th>
                  <th className="px-5 py-3.5 font-semibold">流量大小</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">暂无下载记录</td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="hover:bg-blue-50/40">
                      <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">{new Date(r.created_at).toLocaleString('zh-CN')}</td>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">{r.file_name} (v{r.version})</td>
                      <td className="px-5 py-3.5 font-mono font-semibold text-blue-600">{r.ip}</td>
                      <td className="px-5 py-3.5 text-slate-700">{r.country}{r.city ? ` · ${r.city}` : ''}</td>
                      <td className="px-5 py-3.5 text-slate-600">{r.os_name}</td>
                      <td className="px-5 py-3.5 font-mono text-emerald-700">{fmtBytes(r.bytes_size)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {sub === 'installs' && (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">设备 ID</th>
                  <th className="px-5 py-3.5 font-semibold">主机名 / 系统</th>
                  <th className="px-5 py-3.5 font-semibold">客户端版本</th>
                  <th className="px-5 py-3.5 font-semibold">最近 IP / 归属地</th>
                  <th className="px-5 py-3.5 font-semibold">首次装机日期</th>
                  <th className="px-5 py-3.5 font-semibold">累计心跳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-400">暂无装机激活设备</td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.device_id} className="hover:bg-blue-50/40">
                      <td className="px-5 py-3.5 font-mono font-bold text-blue-600">{r.device_id}</td>
                      <td className="px-5 py-3.5 text-slate-900">{r.hostname || '--'} · <span className="text-slate-500">{r.os_name}</span></td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">v{r.app_version}</td>
                      <td className="px-5 py-3.5 text-slate-700">{r.last_ip} · {r.country}{r.city ? ` ${r.city}` : ''}</td>
                      <td className="px-5 py-3.5 text-slate-500">{r.first_seen_date}</td>
                      <td className="px-5 py-3.5 font-mono font-semibold text-emerald-600">{r.heartbeat_count} 次</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
        <AdminPagination
          meta={meta}
          onPageChange={setPage}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      </div>
    </div>
  );
}

/** 2. Server NIC Traffic & Per-User Traffic Monitoring */
export function TrafficMonitorPanel({ api }: { api: ApiFn }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadTraffic = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await api('/api/v1/admin/traffic/overview');
    setLoading(false);
    if (res?.host) {
      setData(res);
    } else {
      setError(res?.message || '无法加载实时网卡与流量数据，请重试');
    }
  }, [api]);

  useEffect(() => {
    loadTraffic();
  }, [loadTraffic]);

  if (!data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
        {error ? (
          <div className="space-y-3">
            <div className="font-semibold text-rose-600">{error}</div>
            <button
              type="button"
              onClick={loadTraffic}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              重新加载
            </button>
          </div>
        ) : loading ? (
          '正在加载实时网卡与流量数据...'
        ) : (
          '暂无网卡流量数据'
        )}
      </div>
    );
  }

  const h = data.host;
  const samples = data.samples || [];
  const maxMbps = Math.max(0.5, ...samples.map((s: any) => Math.max(s.rx_mbps || 0, s.tx_mbps || 0)));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>网卡累计下行 ({h.iface})</span>
            <ArrowDownToLine className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-3 text-2xl font-black text-slate-900">{fmtBytes(h.totalRxBytes)}</div>
          <div className="mt-1 text-xs text-blue-600">今日新增 {fmtBytes(h.todayRxBytes)}</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>网卡累计上行 ({h.iface})</span>
            <ArrowUpFromLine className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-3 text-2xl font-black text-slate-900">{fmtBytes(h.totalTxBytes)}</div>
          <div className="mt-1 text-xs text-emerald-600">今日新增 {fmtBytes(h.todayTxBytes)}</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>服务器 CPU 负载 ({h.cpuCores} 核)</span>
            <Cpu className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-3 text-2xl font-black text-slate-900">{h.cpuLoad}</div>
          <div className="mt-1 text-xs text-slate-500">运行时长 {Math.floor(h.uptimeSeconds / 3600)} 小时</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>内存使用率</span>
            <HardDrive className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-3 text-2xl font-black text-slate-900">{h.memUsedPct}%</div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.min(100, h.memUsedPct)}%` }} />
          </div>
        </div>
      </div>

      {/* Bandwidth Sample Bar Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Activity className="h-4 w-4 text-blue-600" />
            宿主机最近 60 分钟带宽波动 (Mbps)
          </div>
          <div className="flex items-center gap-4 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-blue-500" />下行 RX</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />上行 TX</span>
          </div>
        </div>
        <div className="mt-5 flex h-36 items-end gap-1.5 overflow-x-auto pb-1">
          {samples.length === 0 ? (
            <div className="w-full py-10 text-center text-xs text-slate-400">正在累计分钟级带宽样本...</div>
          ) : (
            samples.map((s: any, idx: number) => (
              <div key={s.id ?? idx} className="group relative flex flex-1 min-w-[8px] items-end gap-0.5 h-full" title={`${s.created_at} | RX ${s.rx_mbps} Mbps / TX ${s.tx_mbps} Mbps`}>
                <div className="w-1/2 rounded-t bg-blue-500/85" style={{ height: `${Math.max(4, (s.rx_mbps / maxMbps) * 100)}%` }} />
                <div className="w-1/2 rounded-t bg-emerald-500/85" style={{ height: `${Math.max(4, (s.tx_mbps / maxMbps) * 100)}%` }} />
              </div>
            ))
          )}
        </div>
      </div>

      {/* Per-User Traffic Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-3.5 text-sm font-bold text-slate-900">
          用户 / 终端流量消耗与远程使用排行 (Top 30)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">用户 / 标识</th>
                <th className="px-5 py-3 font-semibold">IP / 国家</th>
                <th className="px-5 py-3 font-semibold">远程控制次数</th>
                <th className="px-5 py-3 font-semibold">安装包下载流量</th>
                <th className="px-5 py-3 font-semibold">API 请求 / 流量</th>
                <th className="px-5 py-3 font-semibold">最近活跃</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data.topUsers || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-400">暂无用户流量记录</td>
                </tr>
              ) : (
                data.topUsers.map((u: any) => (
                  <tr key={u.subject_key} className="hover:bg-blue-50/40">
                    <td className="px-5 py-3.5 font-bold text-slate-900">{u.username} <span className="font-mono text-[10px] font-normal text-slate-400">({u.subject_key})</span></td>
                    <td className="px-5 py-3.5 font-mono text-blue-600">{u.ip || '--'} <span className="font-sans text-slate-500">· {u.country}</span></td>
                    <td className="px-5 py-3.5 font-mono font-semibold text-indigo-600">{u.remote_sessions} 次</td>
                    <td className="px-5 py-3.5 font-mono text-emerald-700">{fmtBytes(u.download_bytes)}</td>
                    <td className="px-5 py-3.5 font-mono text-slate-700">{u.api_requests} 次 ({fmtBytes(u.api_bytes)})</td>
                    <td className="px-5 py-3.5 text-slate-500">{new Date(u.last_active).toLocaleString('zh-CN')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** 3. Security Shield & Interception Audit Center */
export function SecurityCenterPanel({ api }: { api: ApiFn }) {
  const [events, setEvents] = useState<any[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [meta, setMeta] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });

  const load = useCallback(async () => {
    const res = await api(`/api/v1/admin/security/events?page=${page}&pageSize=${pageSize}`);
    if (res?.events) setEvents(res.events);
    if (res?.settings) setSettings(res.settings);
    if (res?.pagination) setMeta(res.pagination);
  }, [api, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      {/* Edge & Platform Policy Status (Read-Only Indicators — CN IP blocking is permanently disabled per policy) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[
          {
            key: 'anti_red_bot_shield',
            title: '防红 + 反扫铁壁',
            desc: '边缘策略状态：拦截微信/QQ/爬虫与 /.env /.git 探测',
            lockedOff: false,
          },
          {
            key: 'cc_rate_limit',
            title: 'CC 限流 + 防撞库锁',
            desc: '边缘策略状态：Nginx 分层限流 + 登录错密自动锁定',
            lockedOff: false,
          },
          {
            key: 'block_cn_ip',
            title: '中国大陆 IP 放行保障',
            desc: '核心策略锁定：永久允许中国大陆 IP 正常访问（禁止误封）',
            lockedOff: true,
          },
        ].map((item) => {
          const on = item.lockedOff ? false : settings[item.key] === 'true';
          return (
            <div key={item.key} className="flex items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ShieldCheck className={`h-4 w-4 ${item.lockedOff || on ? 'text-emerald-600' : 'text-slate-400'}`} />
                  {item.title}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{item.desc}</p>
              </div>
              <span
                className={`ml-3 shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${
                  item.lockedOff
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                    : on
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                {item.lockedOff ? '全量放行' : on ? '边缘已开启' : '边缘未开启'}
              </span>
            </div>
          );
        })}
      </div>

      {/* Security Interception Audit Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            实时安全拦截与风控告警日志
          </div>
          <span className="text-xs text-slate-400">共 {meta.total} 条拦截记录</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">拦截时间</th>
                <th className="px-5 py-3 font-semibold">事件类型</th>
                <th className="px-5 py-3 font-semibold">源 IP / 国家</th>
                <th className="px-5 py-3 font-semibold">目标路径</th>
                <th className="px-5 py-3 font-semibold">处置动作</th>
                <th className="px-5 py-3 font-semibold">详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-400">当前无安全风控拦截事件</td>
                </tr>
              ) : (
                events.map((e) => (
                  <tr key={e.id} className="hover:bg-rose-50/30">
                    <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">{new Date(e.created_at).toLocaleString('zh-CN')}</td>
                    <td className="px-5 py-3.5 font-mono font-bold text-rose-600">{e.event_type}</td>
                    <td className="px-5 py-3.5 font-mono text-slate-800">{e.ip} <span className="font-sans text-slate-500">· {e.country}</span></td>
                    <td className="px-5 py-3.5 font-mono text-slate-600">{e.path}</td>
                    <td className="px-5 py-3.5">
                      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">{e.action}</span>
                    </td>
                    <td className="max-w-xs truncate px-5 py-3.5 text-slate-500">{e.detail}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <AdminPagination
          meta={meta}
          onPageChange={setPage}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      </div>
    </div>
  );
}
