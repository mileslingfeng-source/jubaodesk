import React, { useEffect, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeftRight, Monitor, UserCog, Settings, CheckCircle2, Search, X, Send } from 'lucide-react';
import { TitleBar } from './components/TitleBar';
import { RemoteView, formatDeviceId } from './components/RemoteView';
import { DevicesView } from './components/DevicesView';
import { AccountView } from './components/AccountView';
import { SettingsView } from './components/SettingsView';
import { AuthModal } from './components/AuthModal';
import { PhoneRemoteViewer } from './components/PhoneRemoteViewer';
import type { BootstrapData } from './types';

type NavTab = 'remote' | 'devices' | 'account' | 'settings';
type ThemeMode = 'light' | 'dark';

const NAV_ITEMS: { key: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'remote', label: '远程支持', icon: ArrowLeftRight },
  { key: 'devices', label: '设备', icon: Monitor },
  { key: 'account', label: '账户管理', icon: UserCog },
  { key: 'settings', label: '设置', icon: Settings },
];

function getInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem('jubaodesk_theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  if (typeof window !== 'undefined' && window.location.search.includes('view=phone-viewer')) {
    return <PhoneRemoteViewer />;
  }
  return <DesktopMainApp />;
}

function DesktopMainApp() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [tab, setTab] = useState<NavTab>('remote');
  const [data, setData] = useState<BootstrapData | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickPwd, setQuickPwd] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [autoLaunch, setAutoLaunch] = useState(false);
  const [appVersion, setAppVersion] = useState('1.9.3');

  useEffect(() => {
    window.jubaodesk
      .getSettings()
      .then((s) => {
        setAutoLaunch(Boolean(s.autoLaunch));
        if (s.version) setAppVersion(s.version);
      })
      .catch(() => {});
  }, []);

  const handleToggleAutoLaunch = async () => {
    const res = await window.jubaodesk.setAutoLaunch(!autoLaunch);
    setAutoLaunch(res.autoLaunch);
    showToast(res.autoLaunch ? '已开启开机自动启动' : '已关闭开机自动启动');
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    const res = await window.jubaodesk.checkUpdate();
    setCheckingUpdate(false);
    if (res.ok && res.hasUpdate && res.downloadUrl) {
      showToast(`发现新版本 v${res.latestVersion}，正在打开下载页...`);
      await window.jubaodesk.openExternal(res.downloadUrl);
    } else {
      showToast(res.message);
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('jubaodesk_theme', theme);
    } catch {}
  }, [theme]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      showToast(next === 'light' ? '已切换至白天亮色主题' : '已切换至黑夜深色主题');
      return next;
    });
  }, [showToast]);

  const loadBootstrap = useCallback(async () => {
    const res = await window.jubaodesk.bootstrap();
    setData(res);
    if (res.sessionExpired) {
      showToast('登录状态已过期，请重新登录云端账号');
      setShowAuth(true);
    }
  }, [showToast]);

  const handleUnauthorized = useCallback(() => {
    setData((prev) => (prev ? { ...prev, authUser: null } : prev));
    showToast('登录会话已失效，请重新登录');
    setShowAuth(true);
  }, [showToast]);

  useEffect(() => {
    loadBootstrap();
    const timer = setInterval(async () => {
      const r = await window.jubaodesk.readyCheck();
      setData((prev) => (prev ? { ...prev, ready: r.ready } : prev));
    }, 15000);
    const offPwd = window.jubaodesk.onPasswordRotated?.((nextPwd) => {
      setData((prev) => (prev ? { ...prev, tempPassword: nextPwd } : prev));
      showToast('会话已结束，随机访问密码已自动刷新');
    });
    const offToast = window.jubaodesk.onAppToast?.((msg) => {
      if (msg) showToast(msg);
    });
    return () => {
      clearInterval(timer);
      if (typeof offPwd === 'function') offPwd();
      if (typeof offToast === 'function') offToast();
    };
  }, [loadBootstrap, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowSearch((v) => !v);
      } else if (e.key === 'Escape') {
        setShowSearch(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleRefreshPassword = async () => {
    const res = await window.jubaodesk.refreshPassword();
    if (res.ok === false || res.error) {
      showToast(res.error || '刷新随机密码失败，请稍后重试');
      return;
    }
    setData((prev) => (prev ? { ...prev, tempPassword: res.tempPassword } : prev));
    showToast('已更新随机访问密码');
  };

  const handleSaveQuickAccess = async (enabled: boolean, fixedPassword: string) => {
    const res = await window.jubaodesk.setQuickAccess(enabled, fixedPassword);
    showToast(res.message);
    if (res.ok) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              quickAccessEnabled: Boolean(res.quickAccessEnabled),
              fixedPassword: res.fixedPassword || '',
            }
          : prev
      );
    }
  };

  const handleConnect = async (id: string, mode: 'desktop' | 'file' | 'view', pwd?: string, alias?: string) => {
    const res = await window.jubaodesk.connect({ id, mode, password: pwd, alias });
    setData((prev) => (prev ? { ...prev, history: res.history } : prev));
    if (res.ok) showToast(`正在连接 ${alias || formatDeviceId(id)}...`);
    else if (!res.needPassword) showToast(res.error || '连接失败');
    return { ok: res.ok, needPassword: res.needPassword };
  };

  const handleLogout = async () => {
    await window.jubaodesk.logout();
    setData((prev) => (prev ? { ...prev, authUser: null } : prev));
    showToast('已安全退出账号');
  };

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#F3F6FB] text-slate-900 transition-colors dark:bg-[#090D16] dark:text-slate-100"
      style={{
        backgroundImage:
          theme === 'light'
            ? 'radial-gradient(ellipse 65% 45% at 75% 0%, rgba(37, 99, 235, 0.06), transparent 60%)'
            : 'radial-gradient(ellipse 65% 45% at 72% 0%, rgba(56, 189, 248, 0.08), transparent 60%)',
      }}
    >
      <TitleBar
        user={data?.authUser || null}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenSearch={() => setShowSearch(true)}
        onOpenAuth={() => setShowAuth(true)}
        onOpenAccount={() => setTab('account')}
      />

      <div className="flex flex-1 overflow-hidden">
        {/* Clean Consumer Left Rail */}
        <aside className="flex w-52 shrink-0 flex-col justify-between border-r border-slate-200/90 bg-white p-3 transition-colors dark:border-white/[0.06] dark:bg-[#0B101C]/80">
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px] font-medium transition-colors ${
                    active
                      ? 'text-blue-700 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-active-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-xl bg-blue-50 ring-1 ring-blue-200/90 dark:bg-[#162544] dark:ring-sky-400/35"
                    />
                  )}
                  <Icon className={`relative z-10 h-4 w-4 ${active ? 'text-blue-600 dark:text-sky-400' : ''}`} />
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => window.jubaodesk.openExternal('https://t.me/jubaodesk')}
              className="flex w-full items-center justify-between rounded-xl border border-blue-200/90 bg-blue-50/80 px-3 py-2.5 text-left text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-400/25 dark:bg-sky-500/12 dark:text-sky-300 dark:hover:bg-sky-500/20"
            >
              <span className="flex items-center gap-2">
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>加入官方交流群</span>
              </span>
              <span className="text-[10px] opacity-75">TG ↗</span>
            </button>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-[11px] text-slate-600 dark:border-white/[0.05] dark:bg-white/[0.02] dark:text-slate-400">
              <div className="font-semibold text-slate-800 dark:text-slate-300">JubaoDesk 永久免费</div>
              <div className="mt-1 text-[10px] text-slate-500">无广告 · 不限速 · 全功能开放</div>
            </div>
          </div>
        </aside>

        {/* Main Workspace + Clean Bottom Status Bar */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <main className="relative flex-1 overflow-hidden">
            {!data ? (
              <div className="flex h-full items-center justify-center text-[13px] text-slate-500 dark:text-slate-400">正在加载...</div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                  className="h-full"
                >
                  {tab === 'remote' && (
                    <RemoteView
                      data={data}
                      onToast={showToast}
                      onRefreshPassword={handleRefreshPassword}
                      onSaveQuickAccess={handleSaveQuickAccess}
                      onConnect={handleConnect}
                    />
                  )}
                  {tab === 'devices' && (
                    <DevicesView
                      data={data}
                      onToast={showToast}
                      onUnauthorized={handleUnauthorized}
                      onConnect={handleConnect}
                    />
                  )}
                  {tab === 'account' && (
                    <AccountView
                      user={data.authUser}
                      onOpenAuth={() => setShowAuth(true)}
                      onUnauthorized={handleUnauthorized}
                      onLogout={handleLogout}
                      onToast={showToast}
                    />
                  )}
                  {tab === 'settings' && (
                    <SettingsView
                      hostname={data.hostname}
                      version={appVersion}
                      theme={theme}
                      autoLaunch={autoLaunch}
                      checkingUpdate={checkingUpdate}
                      quickAccessEnabled={data.quickAccessEnabled}
                      onToggleTheme={toggleTheme}
                      onToggleAutoLaunch={handleToggleAutoLaunch}
                      onCheckUpdate={handleCheckUpdate}
                      onRefreshPassword={handleRefreshPassword}
                      onGoRemote={() => setTab('remote')}
                      onToast={showToast}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            )}
          </main>

          <footer className="flex h-8 shrink-0 items-center justify-between border-t border-slate-200/90 bg-white px-5 text-[11px] text-slate-500 transition-colors dark:border-white/[0.06] dark:bg-[#0B101C]/80 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                {data?.ready && <span className="animate-radar absolute inline-flex h-full w-full rounded-full bg-emerald-500 dark:bg-emerald-400" />}
                <span className={`relative inline-flex h-2 w-2 rounded-full ${data?.ready ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-amber-400'}`} />
              </span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {data?.ready ? '连接准备就绪 (安全连接)' : '正在建立安全连接...'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleToggleAutoLaunch}
                className="text-[11px] text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400"
              >
                开机自启：{autoLaunch ? '开' : '关'}
              </button>
              <span className="text-slate-300 dark:text-white/15">|</span>
              <button
                type="button"
                onClick={handleCheckUpdate}
                className="text-[11px] font-medium text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400"
              >
                {checkingUpdate ? '检查中...' : `v${appVersion} · 检查更新`}
              </button>
            </div>
          </footer>
        </div>
      </div>

      {/* Global Ctrl+K Quick Connect Palette */}
      <AnimatePresence>
        {showSearch && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowSearch(false)}
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/35 pt-24 backdrop-blur-sm dark:bg-black/60"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={async (e) => {
                e.preventDefault();
                const clean = quickQuery.replace(/\D/g, '');
                if (clean.length < 6) {
                  showToast('请输入至少 6 位设备 ID');
                  return;
                }
                if (data?.deviceId && clean === data.deviceId.replace(/\D/g, '')) {
                  showToast('不能远程控制本机自己（请在其他电脑登录同一账号或使用其他设备连接）');
                  return;
                }
                if (!quickPwd.trim()) {
                  showToast('请先输入对方访问密码后再发起连接');
                  return;
                }
                setShowSearch(false);
                const pwd = quickPwd.trim();
                setQuickQuery('');
                setQuickPwd('');
                await handleConnect(clean, 'desktop', pwd);
              }}
              className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/12 dark:bg-[#11192B]"
            >
              <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-white/[0.07]">
                <Search className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <input
                  autoFocus
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="输入对方设备 ID..."
                  className="flex-1 bg-transparent text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
                />
                <button type="button" onClick={() => setShowSearch(false)} className="text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-2.5 dark:border-white/[0.07]">
                <input
                  type="password"
                  value={quickPwd}
                  onChange={(e) => setQuickPwd(e.target.value)}
                  placeholder="输入对方访问密码（连接前自动校验）..."
                  className="flex-1 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700"
                >
                  立即连接
                </button>
              </div>
              <div className="flex items-center justify-between px-4 py-2 text-[11px] text-slate-500">
                <span>输入 ID 与密码后按 Enter 校验并直接进入远程桌面</span>
                <span>ESC 关闭</span>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Auth Modal */}
      <AnimatePresence>
        {showAuth && (
          <AuthModal
            onClose={() => setShowAuth(false)}
            onSuccess={(user) => setData((prev) => (prev ? { ...prev, authUser: user } : prev))}
            onToast={showToast}
          />
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            className="pointer-events-none fixed bottom-10 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-blue-200 bg-white/95 px-4 py-2 text-[12px] font-medium text-slate-800 shadow-[0_12px_32px_rgba(15,23,42,0.14)] backdrop-blur-md dark:border-sky-400/30 dark:bg-[#0F172A]/95 dark:text-white dark:shadow-2xl"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
