import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  Monitor,
  Smartphone,
  FolderSync,
  ScanEye,
  ArrowRight,
  Zap,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import heroEmptyImg from '../assets/hero-empty.jpg';
import type { BootstrapData, ManagedDevice, SessionRecord } from '../types';

interface Props {
  data: BootstrapData;
  onToast: (msg: string) => void;
  onRefreshPassword: () => Promise<void>;
  onSaveQuickAccess: (enabled: boolean, fixedPassword: string) => Promise<void>;
  onConnect: (
    id: string,
    mode: 'desktop' | 'file' | 'view',
    pwd?: string,
    alias?: string
  ) => Promise<{ ok: boolean; needPassword?: boolean }>;
}

export function formatDeviceId(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return digits.replace(/(.{3})/g, '$1 ').trim();
}

const MODES: { key: 'desktop' | 'file' | 'view'; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'desktop', label: '远程控制', icon: Monitor },
  { key: 'file', label: '文件传输', icon: FolderSync },
  { key: 'view', label: '仅查看', icon: ScanEye },
];

export function RemoteView({ data, onToast, onRefreshPassword, onSaveQuickAccess, onConnect }: Props) {
  const [showPwd, setShowPwd] = useState(true);
  const [copiedField, setCopiedField] = useState<'id' | 'pwd' | null>(null);
  const [remoteId, setRemoteId] = useState('');
  const [remotePwd, setRemotePwd] = useState('');
  const [mode, setMode] = useState<'desktop' | 'file' | 'view'>('desktop');
  const [connecting, setConnecting] = useState(false);

  const [editingQuick, setEditingQuick] = useState(false);
  const [fixedPwdInput, setFixedPwdInput] = useState(data.fixedPassword || '');
  const [recentPwdItem, setRecentPwdItem] = useState<SessionRecord | null>(null);
  const [recentPwdInput, setRecentPwdInput] = useState('');
  const [deviceMap, setDeviceMap] = useState<Record<string, ManagedDevice>>({});

  useEffect(() => {
    let alive = true;
    const loadDeviceStatuses = async () => {
      try {
        const res = await window.jubaodesk.listDevices({ page: 1, pageSize: 100 });
        if (!alive || !res?.ok || !Array.isArray(res.devices)) return;
        const next: Record<string, ManagedDevice> = {};
        for (const d of res.devices) {
          const clean = String(d.remoteId || '').replace(/\D/g, '');
          if (clean) next[clean] = d;
        }
        setDeviceMap(next);
      } catch {
        // non-fatal status refresh
      }
    };
    loadDeviceStatuses();
    const timer = window.setInterval(loadDeviceStatuses, 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [data.authUser?.id]);

  const recentHistory = data.history.filter((h) => h.id.replace(/\D/g, '') !== data.deviceId.replace(/\D/g, ''));

  const handleRecentClick = async (item: SessionRecord) => {
    const clean = item.id.replace(/\D/g, '');
    const saved = deviceMap[clean];
    if (saved && !saved.isOnline) {
      onToast(`设备「${saved.name || item.alias}」当前已离线，无法发起连接`);
      return;
    }
    const res = await onConnect(item.id, item.mode, undefined, saved?.name || item.alias);
    if (res?.needPassword) {
      setRecentPwdItem(item);
      setRecentPwdInput('');
    }
  };

  const handleCopy = async (value: string, field: 'id' | 'pwd', label: string) => {
    await window.jubaodesk.copy(value);
    setCopiedField(field);
    onToast(`已复制${label}`);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = remoteId.replace(/\D/g, '');
    if (clean.length < 6) {
      onToast('请输入完整的对方设备 ID');
      return;
    }
    if (clean === data.deviceId.replace(/\D/g, '')) {
      onToast('不能远程控制本机自己（请在其他电脑登录同一账号或使用其他设备连接）');
      return;
    }
    if (!remotePwd.trim()) {
      onToast('请先输入对方访问密码后再发起连接');
      return;
    }
    setConnecting(true);
    await onConnect(clean, mode, remotePwd.trim());
    setConnecting(false);
  };

  const handleToggleQuickAccess = async () => {
    if (data.quickAccessEnabled) {
      await onSaveQuickAccess(false, data.fixedPassword);
      setEditingQuick(false);
    } else {
      setFixedPwdInput(data.fixedPassword || '');
      setEditingQuick(true);
    }
  };

  const handleConfirmQuickAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fixedPwdInput.trim().length < 6) {
      onToast('固定安全密码至少需要 6 位字符');
      return;
    }
    await onSaveQuickAccess(true, fixedPwdInput.trim());
    setEditingQuick(false);
  };

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-7 py-6">
      {/* Main TeamViewer-inspired Dual Card Panel */}
      <div className="grid grid-cols-12 gap-5">
        {/* Left: 允许远程控制 */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_8px_28px_rgba(15,23,42,0.05)] dark:border-white/[0.08] dark:bg-[#11192B] dark:bg-gradient-to-b dark:from-[#11192B] dark:to-[#0D1322] dark:shadow-[0_14px_38px_rgba(0,0,0,0.35)]"
        >
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-slate-900 dark:text-white">允许远程控制</h2>
              <span className="text-[11px] font-medium text-slate-400">{data.hostname}</span>
            </div>

            {/* Your ID */}
            <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/90 p-4 dark:border-white/[0.06] dark:bg-[#090E1A]/90">
              <div className="flex items-center justify-between text-[12px] text-slate-500 dark:text-slate-400">
                <span>您的 ID</span>
                <button
                  disabled={!data.deviceId}
                  onClick={() => data.deviceId && handleCopy(data.deviceId, 'id', '设备 ID')}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 dark:text-sky-400 dark:hover:bg-sky-500/10 dark:hover:text-sky-300"
                >
                  {copiedField === 'id' ? <Check className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedField === 'id' ? '已复制' : '复制'}
                </button>
              </div>
              <div className="mt-1.5 font-mono text-[30px] font-bold tracking-[0.07em] tabular-nums text-slate-900 dark:text-white">
                {data.deviceId ? formatDeviceId(data.deviceId) : <span className="font-sans text-[18px] font-medium tracking-normal text-slate-400 dark:text-slate-500">引擎初始化中...</span>}
              </div>
            </div>

            {/* Random Password */}
            <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/90 px-4 py-3 dark:border-white/[0.06] dark:bg-[#090E1A]/90">
              <div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>随机密码</span>
                  {data.quickAccessEnabled && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                      固定密码生效中（随机密码已暂停）
                    </span>
                  )}
                </div>
                <div className={`mt-0.5 font-mono text-[16px] font-semibold tracking-widest ${data.quickAccessEnabled ? 'text-slate-400 line-through dark:text-slate-500' : 'text-slate-800 dark:text-slate-100'}`}>
                  {showPwd ? data.tempPassword : '••••••••'}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setShowPwd((v) => !v)}
                  title={showPwd ? '隐藏密码' : '显示密码'}
                  className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  disabled={data.quickAccessEnabled}
                  onClick={onRefreshPassword}
                  title={data.quickAccessEnabled ? '固定密码生效中，关闭快捷访问后可刷新随机密码' : '刷新随机密码'}
                  className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <button
                  onClick={() => handleCopy(data.tempPassword, 'pwd', '随机密码')}
                  title="复制密码"
                  className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-sky-300"
                >
                  {copiedField === 'pwd' ? <Check className="h-4 w-4 text-emerald-500 dark:text-emerald-400" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Quick Access / Custom Fixed Password */}
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-white/[0.06]">
            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2.5 text-[12px] text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={data.quickAccessEnabled}
                  onChange={handleToggleQuickAccess}
                  className="h-4 w-4 rounded border-slate-300 accent-blue-600 dark:border-white/20 dark:bg-[#090E1A] dark:accent-sky-500"
                />
                <span className="font-medium">为此设备授予“快捷访问”</span>
                {data.quickAccessEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-0">
                    <Zap className="h-2.5 w-2.5" />
                    固定密码已开启
                  </span>
                )}
              </label>
              <button
                type="button"
                onClick={() => {
                  setEditingQuick((v) => {
                    if (!v) setFixedPwdInput(data.fixedPassword || '');
                    return !v;
                  });
                }}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
              >
                {editingQuick ? '收起' : data.quickAccessEnabled ? '修改固定密码' : '配置固定密码'}
              </button>
            </div>

            <AnimatePresence>
              {editingQuick && (
                <motion.form
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  onSubmit={handleConfirmQuickAccess}
                  className="mt-3 overflow-hidden"
                >
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                      <input
                        type="password"
                        value={fixedPwdInput}
                        onChange={(e) => setFixedPwdInput(e.target.value)}
                        placeholder="设置至少 6 位自定义固定密码"
                        className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-8 text-[12px] text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-sky-400/60"
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-3.5 text-[12px] font-medium text-white hover:bg-blue-700 dark:bg-sky-500 dark:hover:bg-sky-400"
                    >
                      保存启用
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </motion.section>

        {/* Right: 控制远程设备 */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_8px_28px_rgba(15,23,42,0.05)] dark:border-white/[0.08] dark:bg-[#11192B] dark:bg-gradient-to-b dark:from-[#11192B] dark:to-[#0D1322] dark:shadow-[0_14px_38px_rgba(0,0,0,0.35)]"
        >
          <form onSubmit={handleConnectSubmit} className="flex h-full flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-slate-900 dark:text-white">控制远程设备</h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-300">
                  <Sparkles className="h-3 w-3" />
                  高清低延迟
                </span>
              </div>

              {/* Mode Switcher */}
              <div className="mt-4 inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-white/[0.06] dark:bg-[#090E1A]">
                {MODES.map((m) => {
                  const Icon = m.icon;
                  const active = mode === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setMode(m.key)}
                      className={`relative flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                        active ? 'text-blue-700 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="remote-mode-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-white shadow-xs ring-1 ring-slate-200/80 dark:bg-sky-500/20 dark:shadow-none dark:ring-sky-400/35"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5" />
                      <span className="relative z-10">{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">对方设备 ID</label>
                  <input
                    type="text"
                    value={remoteId}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
                      setRemoteId(formatDeviceId(digits));
                    }}
                    placeholder="输入最终用户的设备 ID，例如 973 476 748"
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 font-mono text-[15px] tracking-wider text-slate-900 placeholder:font-sans placeholder:text-[13px] placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-sky-400/60 dark:focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    访问密码（必填，连接前将自动校验密码正确性）
                  </label>
                  <input
                    required
                    type="password"
                    value={remotePwd}
                    onChange={(e) => setRemotePwd(e.target.value)}
                    placeholder="请输入对方随机密码或固定密码"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-[13px] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-sky-400/60"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end">
              <motion.button
                whileHover={{ scale: 1.015 }}
                whileTap={{ scale: 0.985 }}
                disabled={connecting}
                type="submit"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#2563EB] px-7 text-[13px] font-semibold text-white shadow-[0_8px_22px_rgba(37,99,235,0.28)] hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                <span>{connecting ? '正在连接...' : '连接'}</span>
                <ArrowRight className="h-4 w-4" />
              </motion.button>
            </div>
          </form>
        </motion.section>
      </div>

      {/* Bottom: Quick Reconnect or Bespoke Illustration */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08 }}
        className="flex flex-1 flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.04)] dark:border-white/[0.07] dark:bg-[#0D1322]/90 dark:shadow-none"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">最近的连接</h3>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">支持全平台免费无限时长远程协助</span>
        </div>

        {recentHistory.length === 0 ? (
          <div className="relative mt-3 flex flex-1 items-center justify-between overflow-hidden rounded-xl border border-blue-100/90 bg-gradient-to-r from-blue-50/70 via-white to-sky-50/70 px-8 py-3 dark:border-white/[0.05] dark:from-[#0B1120] dark:via-[#0B1120] dark:to-[#0B1120]">
            <div className="z-10 max-w-sm">
              <h4 className="text-[16px] font-semibold text-slate-900 dark:text-white">安全、顺畅、永久免费远程控制</h4>
              <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
                在左侧「设备」中可统一管理个人与办公电脑，配置固定密码后即可实现一键快捷访问，无需每次重复输入密码。
              </p>
            </div>
            <div className="relative h-40 w-76 shrink-0 overflow-hidden rounded-xl shadow-sm dark:shadow-none">
              <img
                src={heroEmptyImg}
                alt="JubaoDesk 远程协助"
                className="h-full w-full object-cover opacity-95"
                style={{
                  maskImage: 'radial-gradient(ellipse 88% 88% at 55% 50%, black 55%, transparent 100%)',
                  WebkitMaskImage: 'radial-gradient(ellipse 88% 88% at 55% 50%, black 55%, transparent 100%)',
                }}
              />
            </div>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-3 gap-3">
            {recentHistory.slice(0, 6).map((item) => {
              const clean = item.id.replace(/\D/g, '');
              const saved = deviceMap[clean];
              const isOffline = Boolean(saved && !saved.isOnline);
              const isOnline = Boolean(saved && saved.isOnline);
              const isMobileTarget = saved?.deviceType === 'android' || saved?.deviceType === 'ios';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isOffline}
                  onClick={() => handleRecentClick(item)}
                  className={`group flex items-center justify-between rounded-xl border p-3.5 text-left transition-all ${
                    isOffline
                      ? 'cursor-not-allowed border-slate-200/70 bg-slate-50/50 opacity-70 dark:border-white/[0.05] dark:bg-[#11192B]/40'
                      : 'border-slate-200/80 bg-slate-50/80 hover:border-blue-300 hover:bg-blue-50/50 dark:border-white/[0.07] dark:bg-[#11192B]/80 dark:hover:border-sky-400/35 dark:hover:bg-[#152036]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isOffline
                          ? 'bg-slate-200/80 text-slate-500 dark:bg-white/[0.07] dark:text-slate-400'
                          : 'bg-blue-100 text-blue-600 dark:bg-sky-500/12 dark:text-sky-400'
                      }`}
                    >
                      {isMobileTarget ? <Smartphone className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}
                      {saved && (
                        <span
                          className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#11192B] ${
                            isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-[13px] font-semibold ${
                            isOffline ? 'text-slate-500 dark:text-slate-400' : 'text-slate-800 dark:text-white'
                          }`}
                        >
                          {saved?.name || item.alias}
                        </span>
                        {isOffline && (
                          <span className="shrink-0 rounded bg-slate-200/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-400">
                            已离线
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDeviceId(item.id)}
                      </div>
                    </div>
                  </div>
                  {isOffline ? (
                    <span className="shrink-0 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      离线
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] font-semibold text-blue-600 opacity-0 transition-opacity group-hover:opacity-100 dark:text-sky-400">
                      连接 →
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </motion.section>

      {/* Password Prompt Modal when clicking a Recent Device without saved quickPassword */}
      <AnimatePresence>
        {recentPwdItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setRecentPwdItem(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-sm dark:bg-black/65"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!recentPwdInput.trim()) {
                  onToast('请输入访问密码');
                  return;
                }
                const target = recentPwdItem;
                const pwd = recentPwdInput.trim();
                setRecentPwdItem(null);
                setRecentPwdInput('');
                await onConnect(target.id, target.mode, pwd, target.alias);
              }}
              className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#11192B]"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">输入访问密码</h3>
                <button
                  type="button"
                  onClick={() => setRecentPwdItem(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[12px] text-slate-500 dark:text-slate-400">
                目标设备：<span className="font-semibold text-slate-800 dark:text-slate-200">{recentPwdItem.alias}</span>（{formatDeviceId(recentPwdItem.id)}）
              </p>
              <input
                autoFocus
                type="password"
                value={recentPwdInput}
                onChange={(e) => setRecentPwdInput(e.target.value)}
                placeholder="请输入对方随机密码或固定密码"
                className="mt-4 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-[13px] text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:focus:border-sky-400/60"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRecentPwdItem(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-[12px] font-medium text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.05]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-[12px] font-semibold text-white hover:bg-blue-700"
                >
                  立即连接
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
