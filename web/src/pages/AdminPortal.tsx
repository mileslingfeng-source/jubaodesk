import React, { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  Users,
  Monitor,
  ShieldAlert,
  Database,
  LogOut,
  Search,
  Download,
  RefreshCw,
  Globe,
  Ban,
  CheckCircle2,
  Trash2,
  ArrowLeft,
  HardDrive,
  Activity,
  MoreHorizontal,
  Copy,
  Bug,
  TrendingUp,
  Wifi,
  ShieldCheck,
  Bot,
} from 'lucide-react';
import { AdminLogin } from '../components/AdminLogin';
import { BrandLogo } from '../components/BrandLogo';
import { AdminPagination, type AdminPaginationMeta } from '../components/AdminPagination';
import { GrowthAnalyticsPanel, TrafficMonitorPanel, SecurityCenterPanel } from '../components/AdminAnalyticsPanels';
import { AiGuardianPanel } from '../components/AiGuardianPanel';
import { TiltSpotlightCard, RollingCounter } from '../components/MotionKit';

type AdminTab = 'overview' | 'ai_guardian' | 'growth' | 'traffic' | 'security' | 'users' | 'devices' | 'logs' | 'ai_issues' | 'database';

interface AiIssueRow {
  fingerprint: string;
  service: string;
  error_type: string;
  message: string;
  status: string;
  occurrences: number;
  affected_users_count: number;
  impact_score: number;
  first_seen: string;
  last_seen: string;
  last_build_sha: string;
  last_version: string;
  spike_detected_at: string;
}

interface AdminUserRow {
  id: number;
  username: string;
  email: string;
  role: string;
  status: string;
  avatarColor: string;
  createdAt: string;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  lastLoginCountry: string | null;
  lastLoginLocation: string | null;
  lastDeviceName: string | null;
  deviceCount: number;
  loginCount: number;
}

interface LoginLogRow {
  id: number;
  username: string;
  email: string;
  ip: string;
  country: string;
  region: string;
  city: string;
  isp: string;
  device_id: string;
  device_name: string;
  os_info: string;
  status: string;
  created_at: string;
}

interface AdminDeviceRow {
  id: number;
  name: string;
  remote_id: string;
  has_quick_access: number;
  os_name: string;
  is_online: number;
  owner_username: string;
  group_name: string | null;
  last_seen_at: string;
}

export function AdminPortal({ onBackHome }: { onBackHome: () => void }) {
  const [token, setToken] = useState<string>(() => localStorage.getItem('jb_admin_token') || '');
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<{
    kpi: {
      totalUsers: number;
      activeUsers: number;
      totalDevices: number;
      onlineDevices: number;
      totalLogins: number;
      totalSessions: number;
      todaySessions?: number;
      totalVisits?: number;
      todayVisits?: number;
      todayUniqueVisitors?: number;
      totalDownloads?: number;
      todayDownloads?: number;
      totalInstalls?: number;
      todayInstalls?: number;
      todaySecurityBlocks?: number;
      dbSizeBytes: number;
    };
    dailyTrend?: { date: string; pv: number; uv: number; downloads: number; installs: number; sessions: number }[];
    countryStats: { country: string; count: number }[];
  } | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [userStatus, setUserStatus] = useState<'all' | 'active' | 'disabled'>('all');
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(15);
  const [userMeta, setUserMeta] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });

  const [devices, setDevices] = useState<AdminDeviceRow[]>([]);
  const [devQuery, setDevQuery] = useState('');
  const [devStatus, setDevStatus] = useState<'all' | 'online' | 'offline'>('all');
  const [devPage, setDevPage] = useState(1);
  const [devPageSize, setDevPageSize] = useState(15);
  const [devMeta, setDevMeta] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });

  const [logs, setLogs] = useState<LoginLogRow[]>([]);
  const [logQuery, setLogQuery] = useState('');
  const [logStatus, setLogStatus] = useState<'all' | 'success' | 'failed'>('all');
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(15);
  const [logMeta, setLogMeta] = useState<AdminPaginationMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });

  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [aiIssues, setAiIssues] = useState<AiIssueRow[]>([]);
  const [selectedIssueCtx, setSelectedIssueCtx] = useState<Record<string, unknown> | null>(null);
  const [dbTables, setDbTables] = useState<{ name: string; count: number }[]>([]);
  const [dbPath, setDbPath] = useState('');
  const [selectedTable, setSelectedTable] = useState('users');
  const [tableRows, setTableRows] = useState<Record<string, unknown>[]>([]);
  const [tableError, setTableError] = useState('');
  const [overviewError, setOverviewError] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    type: 'delete_user' | 'delete_device';
    id: number;
    label: string;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // 300ms debounced search queries to avoid flooding backend on every keystroke
  const [debouncedUserQuery, setDebouncedUserQuery] = useState('');
  const [debouncedDevQuery, setDebouncedDevQuery] = useState('');
  const [debouncedLogQuery, setDebouncedLogQuery] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedUserQuery(userQuery), 300);
    return () => window.clearTimeout(t);
  }, [userQuery]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedDevQuery(devQuery), 300);
    return () => window.clearTimeout(t);
  }, [devQuery]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedLogQuery(logQuery), 300);
    return () => window.clearTimeout(t);
  }, [logQuery]);

  useEffect(() => {
    const close = () => setOpenMenuKey(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const handleUnauthorized = useCallback(() => {
    localStorage.removeItem('jb_admin_token');
    setToken('');
  }, []);

  const handleAdminLogout = async () => {
    if (token) {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    handleUnauthorized();
  };

  const api = useCallback(
    async (path: string, opts: RequestInit = {}) => {
      try {
        const r = await fetch(path, {
          ...opts,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(opts.headers || {}),
          },
        });
        if (r.status === 401 || r.status === 403) {
          handleUnauthorized();
        }
        const raw = await r.text();
        let parsed: Record<string, any> = {};
        try {
          parsed = raw ? JSON.parse(raw) : {};
        } catch {
          parsed = { ok: false, message: r.ok ? '响应格式异常' : `服务暂时繁忙 (HTTP ${r.status})` };
        }
        if (!r.ok && !parsed.message) {
          parsed.message = `请求失败 (HTTP ${r.status})`;
        }
        return parsed;
      } catch {
        return { ok: false, message: '网络连接异常，请检查网络后重试' };
      }
    },
    [token, handleUnauthorized]
  );

  const loadActiveTab = useCallback(async () => {
    if (!token) return;
    if (tab === 'ai_guardian' || tab === 'growth' || tab === 'traffic' || tab === 'security') return;
    setLoading(true);
    try {
      if (tab === 'overview') {
        setOverviewError('');
        const [ov, lg] = await Promise.all([
          api('/api/v1/admin/overview'),
          api('/api/v1/admin/login-logs?page=1&pageSize=5'),
        ]);
        if (ov?.kpi) {
          setOverview(ov as typeof overview);
        } else {
          setOverviewError(ov?.message || '总览数据加载失败，请重试');
        }
        if (lg?.logs) setLogs(lg.logs);
      } else if (tab === 'users') {
        const us = await api(
          `/api/v1/admin/users?q=${encodeURIComponent(debouncedUserQuery)}&status=${userStatus}&page=${userPage}&pageSize=${userPageSize}`
        );
        if (us?.users) {
          setUsers(us.users);
          if (us.pagination) setUserMeta(us.pagination);
        }
      } else if (tab === 'devices') {
        const dv = await api(
          `/api/v1/admin/devices?q=${encodeURIComponent(debouncedDevQuery)}&status=${devStatus}&page=${devPage}&pageSize=${devPageSize}`
        );
        if (dv?.devices) {
          setDevices(dv.devices);
          if (dv.pagination) setDevMeta(dv.pagination);
        }
      } else if (tab === 'logs') {
        const lg = await api(
          `/api/v1/admin/login-logs?q=${encodeURIComponent(debouncedLogQuery)}&status=${logStatus}&page=${logPage}&pageSize=${logPageSize}`
        );
        if (lg?.logs) {
          setLogs(lg.logs);
          if (lg.pagination) setLogMeta(lg.pagination);
        }
      } else if (tab === 'ai_issues') {
        const aiTop = await api('/internal/ai/issues/top?limit=30&status=all');
        if (aiTop?.issues) setAiIssues(aiTop.issues);
      } else if (tab === 'database') {
        const dbInfo = await api('/api/v1/admin/db/tables');
        if (dbInfo?.tables) {
          setDbTables(dbInfo.tables);
          setDbPath(dbInfo.dbPath || '');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [
    token,
    tab,
    api,
    debouncedUserQuery,
    userStatus,
    userPage,
    userPageSize,
    debouncedDevQuery,
    devStatus,
    devPage,
    devPageSize,
    debouncedLogQuery,
    logStatus,
    logPage,
    logPageSize,
  ]);

  useEffect(() => {
    loadActiveTab();
  }, [loadActiveTab]);

  useEffect(() => {
    if (!token || tab !== 'database') return;
    setTableRows([]);
    setTableError('');
    api(`/api/v1/admin/db/table/${selectedTable}`).then((res) => {
      if (Array.isArray(res?.rows)) {
        setTableRows(res.rows);
      } else {
        setTableRows([]);
        setTableError(res?.message || '读取该数据表失败，请稍后重试');
      }
    });
  }, [token, tab, selectedTable, api]);

  const executeConfirmAction = async () => {
    if (!confirmAction || confirmBusy) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.type === 'delete_user') {
        await api(`/api/v1/admin/users/${confirmAction.id}`, { method: 'DELETE' });
      } else {
        await api(`/api/v1/admin/devices/${confirmAction.id}`, { method: 'DELETE' });
      }
      setConfirmAction(null);
      await loadActiveTab();
    } finally {
      setConfirmBusy(false);
    }
  };

  const exportCsv = () => {
    const headers = ['ID', '用户名', '邮箱', 'IP地址', '国家', '省市', 'ISP', '设备', '状态', '登录时间'];
    const lines = logs.map((l) =>
      [l.id, l.username, l.email, l.ip, l.country, `${l.region} ${l.city}`, l.isp, l.device_name, l.status, l.created_at]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob(['\ufeff' + [headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jubaodesk-login-audit-${Date.now()}.csv`;
    a.click();
  };

  if (!token) {
    return <AdminLogin onSuccess={(t) => setToken(t)} onBackHome={onBackHome} />;
  }

  const navs: { key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'overview', label: '全局数据大盘', icon: LayoutDashboard },
    { key: 'ai_guardian', label: 'AI 守护中心', icon: Bot },
    { key: 'growth', label: '访问 / 下载 / 装机', icon: TrendingUp },
    { key: 'traffic', label: '服务器与用户流量', icon: Wifi },
    { key: 'security', label: '安全防护中心', icon: ShieldCheck },
    { key: 'users', label: '用户与地理管理', icon: Users },
    { key: 'devices', label: '全局设备资产', icon: Monitor },
    { key: 'logs', label: 'IP / 登录审计', icon: ShieldAlert },
    { key: 'ai_issues', label: 'AI 异常诊断', icon: Bug },
    { key: 'database', label: '数据库管理', icon: Database },
  ];

  const tableColumns = tableRows.length > 0 ? Object.keys(tableRows[0]) : [];

  return (
    <div className="flex min-h-screen w-full bg-[#F4F7FB] text-slate-900">
      {/* Crisp White Enterprise Sidebar */}
      <aside className="flex w-68 shrink-0 flex-col justify-between border-r border-slate-200 bg-white p-5">
        <div>
          <div className="flex items-center gap-3 px-2 py-1">
            <BrandLogo size={34} />
            <div>
              <div className="text-sm font-extrabold text-slate-900">JubaoDesk 总后台</div>
              <div className="text-[11px] font-medium text-emerald-600">v1.8.5 · 全用户免费</div>
            </div>
          </div>

          <nav className="mt-7 space-y-1.5">
            {navs.map((n) => {
              const Icon = n.icon;
              const active = tab === n.key;
              return (
                <button
                  key={n.key}
                  onClick={() => setTab(n.key)}
                  className={`relative flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                    active ? 'text-blue-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="admin-sidebar-pill"
                      transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-blue-50 ring-1 ring-blue-200"
                    />
                  )}
                  <Icon className={`relative z-10 h-4.5 w-4.5 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                  <span className="relative z-10">{n.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5 border-t border-slate-100 pt-4">
          <button
            onClick={onBackHome}
            className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-blue-600"
          >
            <ArrowLeft className="h-4 w-4" />
            返回 JubaoDesk 官网
          </button>
          <button
            onClick={handleAdminLogout}
            className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            退出管理员登录
          </button>
        </div>
      </aside>

      {/* Full-Width Bright Workspace */}
      <main className="flex-1 overflow-y-auto px-10 py-8">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {navs.find((n) => n.key === tab)?.label}
            </h1>
            <p className="mt-1 text-xs font-medium text-slate-500">
              全用户永久免费策略生效中 · 实时同步 SQLite 生产数据库与 GeoIP 安全审计
            </p>
          </div>
          <button
            onClick={loadActiveTab}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:border-blue-300 hover:text-blue-600"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            刷新实时数据
          </button>
        </div>

        {/* AI GUARDIAN COMMAND CENTER */}
        {tab === 'ai_guardian' && <AiGuardianPanel token={token} onUnauthorized={handleUnauthorized} />}

        {/* OVERVIEW */}
        {tab === 'overview' && !overview && (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500 shadow-xs">
            {overviewError ? (
              <div className="space-y-3">
                <div className="font-semibold text-rose-600">{overviewError}</div>
                <button
                  type="button"
                  onClick={loadActiveTab}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  重新加载大盘
                </button>
              </div>
            ) : (
              '正在加载全局运营大盘数据...'
            )}
          </div>
        )}
        {tab === 'overview' && overview && (
          <div className="space-y-7">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { label: '今日 / 累计访问量 (PV)', num: overview.kpi.todayVisits || 0, suffix: '', sub: `今日 UV ${overview.kpi.todayUniqueVisitors || 0} · 累计 ${overview.kpi.totalVisits || 0}`, icon: Globe, color: 'bg-blue-50 text-blue-600' },
                { label: '安装包总下载量', num: overview.kpi.totalDownloads || 0, suffix: '', sub: `今日新增下载 ${overview.kpi.todayDownloads || 0}`, icon: Download, color: 'bg-sky-50 text-sky-600' },
                { label: '客户端总装机量', num: overview.kpi.totalInstalls || 0, suffix: '', sub: `今日新增装机 ${overview.kpi.todayInstalls || 0} · 在线 ${overview.kpi.onlineDevices}`, icon: Monitor, color: 'bg-emerald-50 text-emerald-600' },
                { label: '远程控制总次数', num: overview.kpi.totalSessions || 0, suffix: '', sub: `今日远程 ${overview.kpi.todaySessions || 0} 次 · 注册用户 ${overview.kpi.totalUsers}`, icon: Activity, color: 'bg-indigo-50 text-indigo-600' },
              ].map((c) => {
                const Icon = c.icon;
                return (
                  <TiltSpotlightCard key={c.label} className="p-6">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">{c.label}</span>
                      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${c.color}`}>
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                    </div>
                    <div className="mt-4 text-3xl font-black text-slate-900">
                      <RollingCounter target={c.num} suffix={c.suffix} />
                    </div>
                    <div className="mt-1.5 text-xs font-medium text-emerald-600">{c.sub}</div>
                  </TiltSpotlightCard>
                );
              })}
            </div>

            {overview.dailyTrend && overview.dailyTrend.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <TrendingUp className="h-4.5 w-4.5 text-blue-600" />
                    近 14 天增长趋势（访问量 PV / 装机 / 远程次数）
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    今日安全拦截 {overview.kpi.todaySecurityBlocks || 0} 次 · SQLite {Math.max(1, Math.round(overview.kpi.dbSizeBytes / 1024))} KB
                  </span>
                </div>
                <div className="mt-5 grid grid-cols-7 gap-2 sm:grid-cols-14">
                  {(() => {
                    const maxVal = Math.max(1, ...overview.dailyTrend.map((d) => Math.max(d.pv, d.downloads, d.installs, d.sessions)));
                    return overview.dailyTrend.map((d) => (
                      <div key={d.date} className="flex flex-col items-center gap-1.5" title={`${d.date} | PV:${d.pv} UV:${d.uv} 下载:${d.downloads} 装机:${d.installs} 远程:${d.sessions}`}>
                        <div className="flex h-24 w-full items-end justify-center gap-0.5 rounded-lg bg-slate-50 p-1">
                          <div className="w-1.5 rounded-t bg-blue-500" style={{ height: `${Math.max(6, (d.pv / maxVal) * 100)}%` }} />
                          <div className="w-1.5 rounded-t bg-emerald-500" style={{ height: `${Math.max(6, (d.installs / maxVal) * 100)}%` }} />
                          <div className="w-1.5 rounded-t bg-indigo-500" style={{ height: `${Math.max(6, (d.sessions / maxVal) * 100)}%` }} />
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">{d.date.slice(5)}</span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs xl:col-span-7">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Globe className="h-4.5 w-4.5 text-blue-600" />
                  访客与登录国家 / 地区地理分布
                </div>
                <div className="mt-5 space-y-4">
                  {(() => {
                    const geoDenom = Math.max(
                      1,
                      (overview.kpi.totalVisits || 0) + overview.kpi.totalLogins,
                      ...overview.countryStats.map((c) => c.count)
                    );
                    return overview.countryStats.map((cs) => (
                      <div key={cs.country} className="flex items-center gap-4 text-xs">
                        <span className="w-40 truncate font-semibold text-slate-700">{cs.country}</span>
                        <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(100, Math.max(8, (cs.count / geoDenom) * 100))}%` }}
                            transition={{ duration: 0.6 }}
                            className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                          />
                        </div>
                        <span className="w-14 text-right font-mono font-semibold text-slate-600">{cs.count} 次</span>
                      </div>
                    ));
                  })()}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs xl:col-span-5">
                <div className="text-sm font-bold text-slate-900">最新登录安全动态</div>
                <div className="mt-4 space-y-3">
                  {logs.slice(0, 5).map((l) => (
                    <div key={l.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{l.username}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {l.ip} · {l.country} · {l.device_name || '桌面端'}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          l.status === 'failed' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'
                        }`}
                      >
                        {l.status === 'failed' ? '失败' : '成功'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* GROWTH & VISITOR TRACKING DATA CENTER */}
        {tab === 'growth' && <GrowthAnalyticsPanel api={api} />}

        {/* SERVER & USER TRAFFIC MONITOR */}
        {tab === 'traffic' && <TrafficMonitorPanel api={api} />}

        {/* SECURITY SHIELD CENTER */}
        {tab === 'security' && <SecurityCenterPanel api={api} />}

        {/* USERS */}
        {tab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={userQuery}
                  onChange={(e) => {
                    setUserQuery(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder="按用户名 / 邮箱 / 登录 IP / 国家搜索"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-4 pl-11 text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold">
                {[
                  { k: 'all', l: '全部' },
                  { k: 'active', l: '正常' },
                  { k: 'disabled', l: '已停用' },
                ].map((f) => (
                  <button
                    key={f.k}
                    onClick={() => {
                      setUserStatus(f.k as 'all' | 'active' | 'disabled');
                      setUserPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 transition-colors ${
                      userStatus === f.k ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {f.l}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">用户 / 邮箱</th>
                      <th className="px-5 py-3.5 font-semibold">最近登录 IP</th>
                      <th className="px-5 py-3.5 font-semibold">国家 / 地区地址</th>
                      <th className="px-5 py-3.5 font-semibold">设备信息</th>
                      <th className="px-5 py-3.5 font-semibold">最近登录时间</th>
                      <th className="px-5 py-3.5 font-semibold">状态</th>
                      <th className="px-5 py-3.5 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                          暂无匹配的用户记录
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const mKey = `user-${u.id}`;
                        return (
                          <tr key={u.id} className="hover:bg-blue-50/40">
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <span
                                  className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                                  style={{ backgroundColor: u.avatarColor || '#2563EB' }}
                                >
                                  {u.username.slice(0, 1).toUpperCase()}
                                </span>
                                <div>
                                  <div className="font-bold text-slate-900">
                                    {u.username}
                                    {u.role === 'admin' && (
                                      <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                        超管
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500">{u.email}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-4 font-mono font-semibold text-blue-600">{u.lastLoginIp || '--'}</td>
                            <td className="px-5 py-4 text-slate-700">
                              {u.lastLoginCountry || '--'}
                              {u.lastLoginLocation ? ` · ${u.lastLoginLocation}` : ''}
                            </td>
                            <td className="px-5 py-4 text-slate-700">
                              {u.lastDeviceName || '--'} ({u.deviceCount} 台)
                            </td>
                            <td className="px-5 py-4 text-slate-500">
                              {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('zh-CN') : '--'}
                            </td>
                            <td className="px-5 py-4">
                              <span
                                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                                  u.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {u.status === 'active' ? '正常' : '已停用'}
                              </span>
                            </td>
                            <td className="px-5 py-4 text-right">
                              {u.role !== 'admin' && (
                                <div className="relative inline-block">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenMenuKey((cur) => (cur === mKey ? null : mKey));
                                    }}
                                    aria-label="更多操作"
                                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                                  >
                                    <MoreHorizontal className="h-4 w-4" />
                                  </button>
                                  {openMenuKey === mKey && (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      className="absolute top-full right-0 z-30 mt-1.5 w-36 rounded-xl border border-slate-200 bg-white p-1 text-left shadow-xl"
                                    >
                                      <button
                                        onClick={async () => {
                                          setOpenMenuKey(null);
                                          await api(`/api/v1/admin/users/${u.id}/status`, {
                                            method: 'PUT',
                                            body: JSON.stringify({ status: u.status === 'active' ? 'disabled' : 'active' }),
                                          });
                                          loadActiveTab();
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        {u.status === 'active' ? (
                                          <>
                                            <Ban className="h-3.5 w-3.5 text-amber-500" />
                                            停用账号
                                          </>
                                        ) : (
                                          <>
                                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                            恢复账号
                                          </>
                                        )}
                                      </button>
                                      <div className="my-1 border-t border-slate-100" />
                                      <button
                                        onClick={() => {
                                          setOpenMenuKey(null);
                                          setConfirmAction({
                                            type: 'delete_user',
                                            id: u.id,
                                            label: `${u.username} (${u.email})`,
                                          });
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        删除账号
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <AdminPagination
                meta={userMeta}
                onPageChange={setUserPage}
                onPageSizeChange={(s) => {
                  setUserPageSize(s);
                  setUserPage(1);
                }}
              />
            </div>
          </div>
        )}

        {/* DEVICES */}
        {tab === 'devices' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={devQuery}
                  onChange={(e) => {
                    setDevQuery(e.target.value);
                    setDevPage(1);
                  }}
                  placeholder="按设备名 / 设备 ID / 所属用户 / 分组搜索"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-4 pl-11 text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold">
                {[
                  { k: 'all', l: '全部' },
                  { k: 'online', l: '在线' },
                  { k: 'offline', l: '离线' },
                ].map((f) => (
                  <button
                    key={f.k}
                    onClick={() => {
                      setDevStatus(f.k as 'all' | 'online' | 'offline');
                      setDevPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 transition-colors ${
                      devStatus === f.k ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {f.l}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">设备名称</th>
                      <th className="px-5 py-3.5 font-semibold">JubaoDesk ID</th>
                      <th className="px-5 py-3.5 font-semibold">所属用户</th>
                      <th className="px-5 py-3.5 font-semibold">分组</th>
                      <th className="px-5 py-3.5 font-semibold">快捷访问</th>
                      <th className="px-5 py-3.5 font-semibold">在线状态</th>
                      <th className="px-5 py-3.5 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {devices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                          暂无匹配的托管设备
                        </td>
                      </tr>
                    ) : (
                      devices.map((d) => {
                        const mKey = `dev-${d.id}`;
                        return (
                          <tr key={d.id} className="hover:bg-blue-50/40">
                            <td className="px-5 py-4 font-bold text-slate-900">{d.name}</td>
                            <td className="px-5 py-4 font-mono font-semibold text-blue-600">{d.remote_id}</td>
                            <td className="px-5 py-4 text-slate-700">{d.owner_username}</td>
                            <td className="px-5 py-4 text-slate-500">{d.group_name || '未分组'}</td>
                            <td className="px-5 py-4">
                              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${d.has_quick_access ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                                {d.has_quick_access ? '已开启快捷连接' : '未配置'}
                              </span>
                            </td>
                            <td className="px-5 py-4">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                  d.is_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {d.is_online ? '在线' : '离线'}
                              </span>
                            </td>
                            <td className="px-5 py-4 text-right">
                              <div className="relative inline-block">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuKey((cur) => (cur === mKey ? null : mKey));
                                  }}
                                  aria-label="更多操作"
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </button>
                                {openMenuKey === mKey && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute top-full right-0 z-30 mt-1.5 w-36 rounded-xl border border-slate-200 bg-white p-1 text-left shadow-xl"
                                  >
                                    <button
                                      onClick={() => {
                                        navigator.clipboard?.writeText(d.remote_id);
                                        setOpenMenuKey(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                    >
                                      <Copy className="h-3.5 w-3.5 text-blue-600" />
                                      复制设备 ID
                                    </button>
                                    <div className="my-1 border-t border-slate-100" />
                                    <button
                                      onClick={() => {
                                        setOpenMenuKey(null);
                                        setConfirmAction({
                                          type: 'delete_device',
                                          id: d.id,
                                          label: `${d.name} (${d.remote_id})`,
                                        });
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      移除设备
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <AdminPagination
                meta={devMeta}
                onPageChange={setDevPage}
                onPageSizeChange={(s) => {
                  setDevPageSize(s);
                  setDevPage(1);
                }}
              />
            </div>
          </div>
        )}

        {/* AUDIT LOGS */}
        {tab === 'logs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-72">
                  <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={logQuery}
                    onChange={(e) => {
                      setLogQuery(e.target.value);
                      setLogPage(1);
                    }}
                    placeholder="按账号 / IP / 国家城市搜索"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-4 pl-11 text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold">
                  {[
                    { k: 'all', l: '全部' },
                    { k: 'success', l: '成功' },
                    { k: 'failed', l: '失败' },
                  ].map((f) => (
                    <button
                      key={f.k}
                      onClick={() => {
                        setLogStatus(f.k as 'all' | 'success' | 'failed');
                        setLogPage(1);
                      }}
                      className={`rounded-lg px-3 py-1.5 transition-colors ${
                        logStatus === f.k ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {f.l}
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={exportCsv}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                <Download className="h-4 w-4" />
                导出当前页 CSV 报表
              </button>
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">登录时间</th>
                      <th className="px-5 py-3.5 font-semibold">账号</th>
                      <th className="px-5 py-3.5 font-semibold">登录 IP</th>
                      <th className="px-5 py-3.5 font-semibold">国家 / 城市地址</th>
                      <th className="px-5 py-3.5 font-semibold">设备与系统</th>
                      <th className="px-5 py-3.5 font-semibold">结果</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                          暂无匹配的登录审计记录
                        </td>
                      </tr>
                    ) : (
                      logs.map((l) => (
                        <tr key={l.id} className="hover:bg-blue-50/40">
                          <td className="px-5 py-4 text-slate-500">{new Date(l.created_at).toLocaleString('zh-CN')}</td>
                          <td className="px-5 py-4 font-bold text-slate-900">{l.username}</td>
                          <td className="px-5 py-4 font-mono font-semibold text-blue-600">{l.ip}</td>
                          <td className="px-5 py-4 text-slate-700">
                            {l.country} {l.region || l.city ? `· ${[l.region, l.city].filter(Boolean).join(' ')}` : ''}
                          </td>
                          <td className="px-5 py-4 text-slate-600">
                            {l.device_name || '--'} {l.os_info ? `(${l.os_info})` : ''}
                          </td>
                          <td className="px-5 py-4">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                l.status === 'failed' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {l.status === 'failed' ? '失败' : '成功'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <AdminPagination
                meta={logMeta}
                onPageChange={setLogPage}
                onPageSizeChange={(s) => {
                  setLogPageSize(s);
                  setLogPage(1);
                }}
              />
            </div>
          </div>
        )}

        {/* AI DIAGNOSTIC ISSUES */}
        {tab === 'ai_issues' && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">指纹 / 异常类型</th>
                      <th className="px-5 py-3.5 font-semibold">所属端</th>
                      <th className="px-5 py-3.5 font-semibold">影响评分</th>
                      <th className="px-5 py-3.5 font-semibold">频次 / 影响用户</th>
                      <th className="px-5 py-3.5 font-semibold">最近版本 / SHA</th>
                      <th className="px-5 py-3.5 font-semibold">状态</th>
                      <th className="px-5 py-3.5 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {aiIssues.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                          当前全平台运行健康，暂无聚合异常 Issue
                        </td>
                      </tr>
                    ) : (
                      aiIssues.map((iss) => (
                        <tr key={iss.fingerprint} className="hover:bg-blue-50/40">
                          <td className="px-5 py-4">
                            <div className="font-bold text-slate-900">{iss.error_type}</div>
                            <div className="mt-0.5 max-w-md truncate text-[11px] text-slate-500">{iss.message}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">{iss.fingerprint}</div>
                          </td>
                          <td className="px-5 py-4 font-mono text-slate-700">{iss.service}</td>
                          <td className="px-5 py-4 font-mono font-bold text-rose-600">{iss.impact_score}</td>
                          <td className="px-5 py-4 text-slate-700">
                            {iss.occurrences} 次 / {iss.affected_users_count} 人
                          </td>
                          <td className="px-5 py-4 font-mono text-[11px] text-slate-500">
                            v{iss.last_version || '--'} · {(iss.last_build_sha || '').slice(0, 10)}
                          </td>
                          <td className="px-5 py-4">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                iss.status === 'resolved' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {iss.status === 'resolved' ? '已解决' : '待处理'}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={async () => {
                                  const res = await api(`/internal/ai/issues/${iss.fingerprint}/context`);
                                  if (res?.issue) setSelectedIssueCtx(res.issue);
                                }}
                                className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                              >
                                上下文
                              </button>
                              <button
                                onClick={async () => {
                                  await api(`/internal/ai/issues/${iss.fingerprint}/status`, {
                                    method: 'PUT',
                                    body: JSON.stringify({ status: iss.status === 'resolved' ? 'open' : 'resolved' }),
                                  });
                                  loadActiveTab();
                                }}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                              >
                                {iss.status === 'resolved' ? '重开' : '标为已解'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedIssueCtx && (
              <div className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="text-sm font-bold text-slate-900">
                    AI 诊断自包含上下文（{String(selectedIssueCtx.fingerprint || '')}）
                  </div>
                  <button
                    onClick={() => setSelectedIssueCtx(null)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-50"
                  >
                    收起
                  </button>
                </div>
                <pre className="mt-3 max-h-80 overflow-auto rounded-xl bg-slate-900 p-4 font-mono text-[11px] text-sky-200">
                  {JSON.stringify(selectedIssueCtx, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* STRUCTURED DATABASE INSPECTOR */}
        {tab === 'database' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600 shadow-xs">
              <span>
                SQLite 生产库路径：<code className="ml-1 font-mono font-semibold text-blue-600">{dbPath}</code>
              </span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">WAL 模式运行中</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {dbTables.map((t) => (
                <button
                  key={t.name}
                  onClick={() => setSelectedTable(t.name)}
                  className={`rounded-xl px-4 py-2 font-mono text-xs font-semibold transition-all ${
                    selectedTable === t.name
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-600'
                  }`}
                >
                  {t.name} ({t.count})
                </button>
              ))}
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
              {tableError ? (
                <div className="py-12 text-center text-xs text-rose-600 font-semibold">{tableError}</div>
              ) : tableRows.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">当前数据表暂无记录</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50 font-mono text-slate-500">
                    <tr>
                      {tableColumns.map((col) => (
                        <th key={col} className="whitespace-nowrap px-4 py-3 font-semibold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px] text-slate-700">
                    {tableRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-blue-50/30">
                        {tableColumns.map((col) => (
                          <td key={col} className="max-w-[220px] truncate whitespace-nowrap px-4 py-3">
                            {String(row[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Custom Two-Step Confirmation Modal (Zero native confirm()) */}
      {confirmAction && (
        <div
          onClick={() => !confirmBusy && setConfirmAction(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              {confirmAction.type === 'delete_user' ? '确认删除该用户账号？' : '确认移除该托管设备？'}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              即将永久{confirmAction.type === 'delete_user' ? '删除账号' : '移除设备'}「
              <strong className="text-slate-900">{confirmAction.label}</strong>」，此操作不可撤销。
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={executeConfirmAction}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {confirmBusy ? '执行中...' : '确认执行'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
