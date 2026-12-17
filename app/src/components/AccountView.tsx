import React, { useEffect, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LogOut,
  KeyRound,
  ShieldCheck,
  UserCircle2,
  X,
  Lock,
  CheckCircle2,
  RefreshCw,
  Monitor,
  PowerOff,
  History,
} from 'lucide-react';
import { PaginationBar } from './PaginationBar';
import { formatDeviceId } from './RemoteView';
import type { ActiveSessionRow, AuthUser, ConnectionReportRow, LoginAuditRow, PaginationMeta } from '../types';

interface Props {
  user: AuthUser | null;
  onOpenAuth: () => void;
  onUnauthorized: () => void;
  onLogout: () => Promise<void>;
  onToast: (msg: string) => void;
}

type TopTab = 'profile' | 'audit' | 'reports';
type AuditSubTab = 'sessions' | 'all' | 'success' | 'failed';

export function AccountView({ user, onOpenAuth, onUnauthorized, onLogout, onToast }: Props) {
  const [topTab, setTopTab] = useState<TopTab>('profile');
  const [auditTab, setAuditTab] = useState<AuditSubTab>('sessions');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [logins, setLogins] = useState<LoginAuditRow[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [activeSessions, setActiveSessions] = useState<ActiveSessionRow[]>([]);
  const [reports, setReports] = useState<ConnectionReportRow[]>([]);
  const [reportPage, setReportPage] = useState(1);
  const [reportPageSize, setReportPageSize] = useState(10);
  const [reportPagination, setReportPagination] = useState<PaginationMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Change Password Modal (Fixed viewport-adaptive height, never permanently shown inline)
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdErr, setPwdErr] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const loadAudit = useCallback(async () => {
    if (!user) return;
    setLoadingLogs(true);
    if (auditTab === 'sessions') {
      const res = await window.jubaodesk.listAuthSessions();
      setLoadingLogs(false);
      if (res.unauthorized) {
        onUnauthorized();
        return;
      }
      if (res.ok) setActiveSessions(res.sessions);
      return;
    }
    const res = await window.jubaodesk.getMe({ page, pageSize, status: auditTab });
    setLoadingLogs(false);
    if (res.unauthorized) {
      onUnauthorized();
      return;
    }
    if (res.ok) {
      setLogins(res.recentLogins);
      setPagination(res.pagination);
    }
  }, [user, page, pageSize, auditTab, onUnauthorized]);

  const loadReports = useCallback(async () => {
    if (!user) return;
    setLoadingLogs(true);
    const res = await window.jubaodesk.listConnectionReports({ page: reportPage, pageSize: reportPageSize });
    setLoadingLogs(false);
    if (res.unauthorized) {
      onUnauthorized();
      return;
    }
    if (res.ok) {
      setReports(res.sessions);
      setReportPagination(res.pagination);
    }
  }, [user, reportPage, reportPageSize, onUnauthorized]);

  useEffect(() => {
    if (user && topTab === 'audit') loadAudit();
    if (user && topTab === 'reports') loadReports();
  }, [user, topTab, loadAudit, loadReports]);

  const handleRevokeSession = async (s: ActiveSessionRow) => {
    const res = await window.jubaodesk.revokeAuthSession(s.id);
    if (res.unauthorized) {
      onUnauthorized();
      return;
    }
    if (res.ok) {
      onToast(res.revokedSelf ? '当前会话已下线，请重新登录' : `已将设备「${s.deviceName}」强制下线`);
      if (res.revokedSelf) onUnauthorized();
      else await loadAudit();
    } else {
      onToast(res.message || '下线失败');
    }
  };

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr('');
    if (newPwd.length < 6) {
      setPwdErr('新密码长度至少需要 6 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdErr('两次输入的新密码不一致');
      return;
    }
    setSavingPwd(true);
    const res = await window.jubaodesk.changePassword({ oldPassword: oldPwd, newPassword: newPwd });
    setSavingPwd(false);
    if (res.unauthorized) {
      setShowPwdModal(false);
      onUnauthorized();
      return;
    }
    if (res.ok) {
      onToast(res.message || '登录密码已更新');
      setShowPwdModal(false);
      setOldPwd('');
      setNewPwd('');
      setConfirmPwd('');
    } else {
      setPwdErr(res.message);
    }
  };

  if (!user) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <div className="max-w-sm rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#11192B] p-8 shadow-2xl">
          <UserCircle2 className="mx-auto h-12 w-12 text-blue-600 dark:text-sky-400" strokeWidth={1.5} />
          <h3 className="mt-4 text-[16px] font-semibold text-slate-900 dark:text-white">登录您的 JubaoDesk 账号</h3>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
            登录后可跨设备云同步设备列表、自定义分组与一键快捷连接配置，永久免费不限时。
          </p>
          <button
            onClick={onOpenAuth}
            className="mt-5 h-10 w-full rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-[13px] font-semibold text-white hover:from-sky-400 hover:to-blue-500"
          >
            立即登录 / 免费注册
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden px-7 py-5">
      {/* Top Level Tabs */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 dark:border-white/[0.07] pb-3">
        <div className="flex items-center gap-2">
          {[
            { k: 'profile', l: '账户概览与安全' },
            { k: 'audit', l: '活动登录与审计' },
            { k: 'reports', l: '连接报告' },
          ].map((t) => (
            <button
              key={t.k}
              onClick={() => setTopTab(t.k as TopTab)}
              className={`relative rounded-xl px-4 py-2 text-[13px] font-semibold transition-colors ${
                topTab === t.k
                  ? 'text-blue-700 dark:text-white'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-200'
              }`}
            >
              {topTab === t.k && (
                <motion.span
                  layoutId="account-top-tab"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-blue-50 ring-1 ring-blue-200 dark:bg-[#162544] dark:ring-sky-400/35"
                />
              )}
              <span className="relative z-10">{t.l}</span>
            </button>
          ))}
        </div>

        <button
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-[12px] font-semibold text-rose-600 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300 transition-colors hover:bg-rose-500/20"
        >
          <LogOut className="h-3.5 w-3.5" />
          退出登录
        </button>
      </div>

      {/* TAB 1: Profile & Security Actions (Buttons -> Fixed-Height Modals, zero inline form clutter) */}
      {topTab === 'profile' && (
        <div className="mt-5 flex-1 space-y-5 overflow-y-auto pr-1">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#11192B] p-6">
            <div className="flex items-center gap-4">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl text-[20px] font-bold text-slate-900 dark:text-white shadow-lg"
                style={{ backgroundColor: user.avatarColor || '#2563EB' }}
              >
                {user.username.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white">{user.username}</h2>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-0">
                    全功能永久免费
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">{user.email}</p>
              </div>
            </div>
            <div className="text-right text-[11px] text-slate-500">
              <div>账号状态：<span className="text-emerald-400">正常受保护</span></div>
              <div className="mt-1">多端云同步：已开启</div>
            </div>
          </div>

          {/* Security Settings List (Button + Modal pattern) */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#11192B]">
            <div className="border-b border-slate-200/80 dark:border-white/[0.06] px-5 py-3.5 text-[13px] font-semibold text-slate-900 dark:text-white">
              安全与凭据设置
            </div>
            <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
              <div className="flex items-center justify-between px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-sky-500/15 dark:text-blue-600 dark:text-sky-400">
                    <KeyRound className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-[13px] font-medium text-slate-900 dark:text-white">账号登录密码</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">定期更换高强度密码可保障云端设备列表安全</div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setPwdErr('');
                    setShowPwdModal(true);
                  }}
                  className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-blue-600 dark:text-sky-300 dark:hover:bg-sky-500/25"
                >
                  修改密码
                </button>
              </div>

              <div className="flex items-center justify-between px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-[13px] font-medium text-slate-900 dark:text-white">登录安全与地理位置审计</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">自动记录每次登录的设备、公网 IP 与国家/城市归属</div>
                  </div>
                </div>
                <button
                  onClick={() => setTopTab('audit')}
                  className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/[0.04] px-4 py-2 text-[12px] font-medium text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                >
                  查看审计列表
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Active Sessions (Single-Device Kick) + Login Security Audit */}
      {topTab === 'audit' && (
        <div className="mt-4 flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#0D1322]">
          {/* Nested Sub-Tabs Bar */}
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-3 dark:border-white/[0.06]">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[12px] dark:border-white/[0.07] dark:bg-[#090E1A]">
              {[
                { k: 'sessions', l: '活动登录设备' },
                { k: 'all', l: '全部审计记录' },
                { k: 'success', l: '成功登录' },
                { k: 'failed', l: '失败告警' },
              ].map((st) => (
                <button
                  key={st.k}
                  onClick={() => {
                    setAuditTab(st.k as AuditSubTab);
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1 font-medium transition-colors ${
                    auditTab === st.k
                      ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-[#162544] dark:text-sky-300 dark:ring-sky-400/30'
                      : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {st.l}
                </button>
              ))}
            </div>

            <button
              onClick={loadAudit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>

          {auditTab === 'sessions' ? (
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-white text-[11px] font-medium text-slate-500 dark:border-white/[0.07] dark:bg-[#11192B] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">登录设备</th>
                    <th className="px-4 py-2.5">IP 与地区</th>
                    <th className="px-4 py-2.5">最近活跃</th>
                    <th className="px-4 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                  {activeSessions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                        {loadingLogs ? '正在加载活动会话...' : '暂无活动登录设备'}
                      </td>
                    </tr>
                  ) : (
                    activeSessions.map((s) => (
                      <tr key={s.id} className="transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Monitor className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                            <span className="font-medium text-slate-900 dark:text-white">{s.deviceName}</span>
                            {s.isCurrent && (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                当前会话
                              </span>
                            )}
                          </div>
                          {s.osInfo && <div className="mt-0.5 text-[11px] text-slate-400">{s.osInfo}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-blue-600 dark:text-sky-300">{s.ip || '-'}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {s.country}
                            {s.city ? ` · ${s.city}` : ''}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                          {new Date(s.lastActiveAt).toLocaleString('zh-CN')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRevokeSession(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                          >
                            <PowerOff className="h-3 w-3" />
                            {s.isCurrent ? '退出本端' : '强制下线'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 bg-white text-[11px] font-medium text-slate-500 dark:border-white/[0.07] dark:bg-[#11192B] dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">登录时间</th>
                      <th className="px-4 py-2.5">登录设备</th>
                      <th className="px-4 py-2.5">IP 地址</th>
                      <th className="px-4 py-2.5">国家 / 地区</th>
                      <th className="px-4 py-2.5 text-right">状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                    {logins.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                          {loadingLogs ? '正在加载审计记录...' : '暂无符合条件的登录记录'}
                        </td>
                      </tr>
                    ) : (
                      logins.map((l, idx) => (
                        <tr key={l.id ?? idx} className="transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                          <td className="whitespace-nowrap px-4 py-2.5 text-slate-700 dark:text-slate-300">
                            {new Date(l.created_at).toLocaleString('zh-CN')}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                            {l.device_name || '桌面客户端'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-blue-600 dark:text-sky-300">{l.ip}</td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                            {l.country}
                            {l.city ? ` · ${l.city}` : ''}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                l.status === 'failed'
                                  ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
                                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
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

              <PaginationBar
                pagination={pagination}
                onPageChange={(p) => setPage(p)}
                onPageSizeChange={(s) => {
                  setPageSize(s);
                  setPage(1);
                }}
              />
            </>
          )}
        </div>
      )}

      {/* TAB 3: Remote Connection Reports (Paginated) */}
      {topTab === 'reports' && (
        <div className="mt-4 flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#0D1322]">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-3 dark:border-white/[0.06]">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900 dark:text-white">
              <History className="h-4 w-4 text-blue-600 dark:text-sky-400" />
              远程连接历史报告
            </div>
            <button
              onClick={loadReports}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-white text-[11px] font-medium text-slate-500 dark:border-white/[0.07] dark:bg-[#11192B] dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">发起时间</th>
                  <th className="px-4 py-2.5">目标设备</th>
                  <th className="px-4 py-2.5">目标 ID</th>
                  <th className="px-4 py-2.5 text-right">连接模式</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                {reports.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                      {loadingLogs ? '正在加载连接报告...' : '暂无远程连接记录'}
                    </td>
                  </tr>
                ) : (
                  reports.map((r) => (
                    <tr key={r.id} className="transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-700 dark:text-slate-300">
                        {new Date(r.created_at).toLocaleString('zh-CN')}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {r.target_name || `设备 ${r.target_device_id.slice(-4)}`}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-blue-600 dark:text-sky-300">
                        {formatDeviceId(r.target_device_id)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-[#162544] dark:text-sky-300">
                          {r.mode === 'file' ? '文件传输' : r.mode === 'view' ? '仅查看' : '远程桌面'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            pagination={reportPagination}
            onPageChange={(p) => setReportPage(p)}
            onPageSizeChange={(s) => {
              setReportPageSize(s);
              setReportPage(1);
            }}
          />
        </div>
      )}

      {/* Fixed-Height Change Password Modal */}
      <AnimatePresence>
        {showPwdModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowPwdModal(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 p-4 backdrop-blur-sm"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleChangePwd}
              className="flex h-[min(430px,80vh)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11192B] shadow-2xl"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-slate-200 dark:border-white/[0.07] px-6 py-4">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-slate-900 dark:text-white">
                  <KeyRound className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                  修改账号登录密码
                </div>
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.07] hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-3.5 overflow-y-auto px-6 py-5">
                {pwdErr && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-[12px] font-medium text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                    {pwdErr}
                  </div>
                )}
                <div>
                  <label className="mb-1.5 block text-[11px] text-slate-500 dark:text-slate-400">当前密码</label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      required
                      type="password"
                      value={oldPwd}
                      onChange={(e) => setOldPwd(e.target.value)}
                      placeholder="输入当前登录密码"
                      className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] pr-3.5 pl-10 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] text-slate-500 dark:text-slate-400">新密码（至少 6 位）</label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      required
                      type="password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="设置新登录密码"
                      className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] pr-3.5 pl-10 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] text-slate-500 dark:text-slate-400">确认新密码</label>
                  <div className="relative">
                    <CheckCircle2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      required
                      type="password"
                      value={confirmPwd}
                      onChange={(e) => setConfirmPwd(e.target.value)}
                      placeholder="再次输入新密码"
                      className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] pr-3.5 pl-10 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0D1322] px-6 py-3.5">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="rounded-xl border border-slate-200 dark:border-white/10 px-4 py-2 text-[12px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-white/[0.06]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 py-2 text-[12px] font-semibold text-white hover:from-sky-400 hover:to-blue-500 disabled:opacity-60"
                >
                  {savingPwd ? '正在更新...' : '确认修改'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
