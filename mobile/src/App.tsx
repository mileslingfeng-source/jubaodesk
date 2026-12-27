import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Monitor,
  Eye,
  ArrowRight,
  Laptop,
  UserCircle2,
  Settings,
  Plus,
  Search,
  Star,
  Zap,
  Trash2,
  Edit3,
  KeyRound,
  LogOut,
  Sun,
  Moon,
  Send,
  RefreshCw,
  ShieldCheck,
  Clock,
  Smartphone,
  X,
  CheckCircle2,
  AlertCircle,
  Info,
  ExternalLink,
} from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import logoImg from './assets/logo.png';
import {
  APP_VERSION,
  apiRequest,
  formatDeviceId,
  getStoredToken,
  hashDevicePassword,
  setStoredToken,
} from './lib/api';
import { MobileAuthSheet } from './components/MobileAuthSheet';
import { MobileRemoteSession } from './components/MobileRemoteSession';
import { MobileHostPanel } from './components/MobileHostPanel';
import { IosLaserOverlay } from './components/IosLaserOverlay';
import type {
  ActiveSessionRow,
  AuthUser,
  ConnectionReportRow,
  ManagedDevice,
  MobilePrefs,
  RecentItem,
} from './types';

type TabKey = 'remote' | 'devices' | 'account' | 'settings';
type ConnectMode = 'desktop' | 'file' | 'view';

const PREFS_KEY = 'jb_mobile_prefs_v1';
const RECENTS_KEY = 'jb_mobile_recents_v1';

const DEFAULT_PREFS: MobilePrefs = {
  theme: 'light',
  haptics: true,
  displayQuality: 'auto',
  touchMode: 'touchpad',
};

function loadPrefs(): MobilePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<MobilePrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadRecents(): RecentItem[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

type ToastType = 'success' | 'error' | 'info';

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export default function App() {
  const [tab, setTab] = useState<TabKey>('remote');
  const [remoteSubTab, setRemoteSubTab] = useState<'control' | 'host'>('control');
  const [prefs, setPrefs] = useState<MobilePrefs>(loadPrefs);
  const [recents, setRecents] = useState<RecentItem[]>(loadRecents);
  const [toast, setToast] = useState<{ msg: string; type: ToastType } | null>(null);

  // Auth & Cloud data
  const [user, setUser] = useState<AuthUser | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [devices, setDevices] = useState<ManagedDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState('');
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [reports, setReports] = useState<ConnectionReportRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const authEpochRef = useRef(0);

  // Remote connect form
  const [targetId, setTargetId] = useState('');
  const [targetPwd, setTargetPwd] = useState('');
  const [mode, setMode] = useState<ConnectMode>('desktop');
  const [connecting, setConnecting] = useState(false);
  const [activeRemote, setActiveRemote] = useState<{
    remoteId: string;
    alias: string;
    mode: ConnectMode;
    sessionTicket: string;
    passwordHash: string;
  } | null>(null);

  // Prompt password modal (for recent items without saved quick password)
  const [pwdPrompt, setPwdPrompt] = useState<{
    remoteId: string;
    alias: string;
    mode: ConnectMode;
  } | null>(null);
  const [promptPwdValue, setPromptPwdValue] = useState('');

  // Device filters & add/edit modal
  const [devSearch, setDevSearch] = useState('');
  const [devFilter, setDevFilter] = useState<'all' | 'online' | 'quick'>('all');
  const [devModal, setDevModal] = useState<{
    editingId?: number;
    name: string;
    remoteId: string;
    groupName: string;
    quickPassword: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ManagedDevice | null>(null);

  // Account modals
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [accountSubTab, setAccountSubTab] = useState<'sessions' | 'reports'>('sessions');

  // Update check state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{ text: string; downloadUrl?: string } | null>(null);

  const showToast = useCallback((msg: string, type: ToastType = 'success') => {
    setToast({ msg, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const clearSessionState = useCallback(
    (notifyExpired = false) => {
      authEpochRef.current += 1;
      setStoredToken('');
      setUser(null);
      setDevices([]);
      setSessions([]);
      setReports([]);
      setDevicesError('');
      if (notifyExpired) {
        showToast('登录状态已失效，请重新登录', 'error');
        setShowAuth(true);
      }
    },
    [showToast]
  );

  // Android hardware back button handling: dismiss open modals/session instead of exiting immediately
  const backStateRef = useRef({
    confirmDelete: false,
    devModal: false,
    pwdPrompt: false,
    showChangePwd: false,
    showAuth: false,
    activeRemote: false,
  });
  backStateRef.current = {
    confirmDelete: Boolean(confirmDelete),
    devModal: Boolean(devModal),
    pwdPrompt: Boolean(pwdPrompt),
    showChangePwd,
    showAuth,
    activeRemote: Boolean(activeRemote),
  };

  useEffect(() => {
    let handle: { remove: () => Promise<void> } | null = null;
    CapApp.addListener('backButton', () => {
      const s = backStateRef.current;
      if (s.confirmDelete) return setConfirmDelete(null);
      if (s.devModal) return setDevModal(null);
      if (s.pwdPrompt) return setPwdPrompt(null);
      if (s.showChangePwd) return setShowChangePwd(false);
      if (s.showAuth) return setShowAuth(false);
      if (s.activeRemote) {
        setActiveRemote(null);
        showToast('已断开远程会话', 'info');
        return;
      }
      CapApp.minimizeApp().catch(() => {});
    })
      .then((h) => {
        handle = h;
      })
      .catch(() => {});
    return () => {
      handle?.remove().catch(() => {});
    };
  }, [showToast]);

  const triggerHaptic = useCallback(async () => {
    if (!prefs.haptics) return;
    try {
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // web fallback ignore
    }
  }, [prefs.haptics]);

  // Apply theme & status bar
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    } else {
      root.classList.remove('dark');
      StatusBar.setStyle({ style: Style.Light }).catch(() => {});
    }
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  const updatePref = <K extends keyof MobilePrefs>(key: K, value: MobilePrefs[K]) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
    triggerHaptic();
  };

  const saveRecent = useCallback((item: RecentItem) => {
    setRecents((prev) => {
      const next = [item, ...prev.filter((r) => r.id !== item.id)].slice(0, 12);
      try {
        localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const fetchCloudData = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setDevices([]);
      setSessions([]);
      setReports([]);
      setDevicesError('');
      return;
    }
    const epoch = authEpochRef.current;
    setDevicesLoading(true);
    const [meRes, devRes, sessRes, repRes] = await Promise.all([
      apiRequest<{ user?: AuthUser }>('/api/v1/auth/me'),
      apiRequest<{ devices?: ManagedDevice[] }>('/api/v1/devices?page=1&pageSize=100'),
      apiRequest<{ sessions?: ActiveSessionRow[] }>('/api/v1/auth/sessions'),
      apiRequest<{ sessions?: ConnectionReportRow[] }>('/api/v1/sessions/me?page=1&pageSize=50'),
    ]);
    if (epoch !== authEpochRef.current) {
      setDevicesLoading(false);
      return;
    }
    setDevicesLoading(false);

    if (meRes.ok && meRes.data.user) {
      setUser(meRes.data.user);
    } else if (meRes.status === 401) {
      clearSessionState(false);
      return;
    }
    if (devRes.ok && Array.isArray(devRes.data.devices)) {
      setDevices(devRes.data.devices);
      setDevicesError('');
    } else if (devRes.status === 401) {
      clearSessionState(false);
      return;
    } else {
      setDevicesError(devRes.data.message || '设备列表拉取失败，请检查网络后重试');
    }
    if (sessRes.ok && Array.isArray(sessRes.data.sessions)) {
      setSessions(sessRes.data.sessions);
    }
    if (repRes.ok && Array.isArray(repRes.data.sessions)) {
      setReports(repRes.data.sessions);
    }
  }, [clearSessionState]);

  const activeRemoteOpenRef = useRef(false);
  activeRemoteOpenRef.current = Boolean(activeRemote);

  useEffect(() => {
    fetchCloudData();
    const timer = window.setInterval(() => {
      if (getStoredToken() && !activeRemoteOpenRef.current && !document.hidden) {
        fetchCloudData();
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [fetchCloudData]);

  // Core connect flow with pre-connect password check
  const initiateConnect = useCallback(
    async (rawId: string, pwd: string, connectMode: ConnectMode, alias?: string) => {
      const cleanId = rawId.replace(/\D/g, '');
      if (cleanId.length < 6) {
        showToast('请输入正确的目标设备 ID');
        return;
      }
      if (!pwd.trim()) {
        setPwdPrompt({
          remoteId: cleanId,
          alias: alias || `设备 ${cleanId.slice(-4)}`,
          mode: connectMode,
        });
        setPromptPwdValue('');
        return;
      }

      setConnecting(true);
      await triggerHaptic();
      try {
        const pwdHash = await hashDevicePassword(cleanId, pwd);
        const verifyRes = await apiRequest<{
          verified?: boolean | null;
          sessionTicket?: string;
          hostOnline?: boolean;
          reason?: string;
        }>('/api/v1/devices/verify-password', {
          method: 'POST',
          body: { remoteId: cleanId, passwordHash: pwdHash, mode: connectMode },
        });

        if (!verifyRes.ok || verifyRes.data.verified === false) {
          showToast(verifyRes.data.message || '访问密码不正确，请核对后重试', 'error');
          setConnecting(false);
          return;
        }
        if (verifyRes.data.hostOnline === false) {
          showToast('目标电脑当前离线或未打开 JubaoDesk 桌面端，无法连接', 'error');
          setConnecting(false);
          return;
        }
        if (!verifyRes.data.sessionTicket) {
          showToast('目标主机尚未在线同步密码，请确认电脑端已启动 JubaoDesk', 'error');
          setConnecting(false);
          return;
        }

        const displayAlias =
          alias ||
          devices.find((d) => d.remoteId.replace(/\D/g, '') === cleanId)?.name ||
          `设备 ${cleanId.slice(-4)}`;

        // Log session non-blocking
        apiRequest('/api/v1/sessions', {
          method: 'POST',
          body: {
            sourceDeviceId: 'MOBILE',
            targetDeviceId: cleanId,
            targetName: displayAlias,
            mode: connectMode,
          },
        }).catch(() => {});

        saveRecent({
          id: cleanId,
          alias: displayAlias,
          mode: connectMode,
          lastConnectedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });

        setActiveRemote({
          remoteId: cleanId,
          alias: displayAlias,
          mode: connectMode,
          sessionTicket: verifyRes.data.sessionTicket,
          passwordHash: pwdHash,
        });
      } finally {
        setConnecting(false);
      }
    },
    [devices, saveRecent, showToast, triggerHaptic]
  );

  const handleRecentTap = (item: RecentItem) => {
    const matched = devices.find((d) => d.remoteId.replace(/\D/g, '') === item.id);
    if (matched) {
      const canConnect = matched.mobileReady ?? matched.isOnline;
      if (!canConnect) {
        showToast(
          matched.isOnline
            ? '目标电脑尚未启用移动远控通道，请升级或重启对方桌面端'
            : '该设备当前离线，请先在对方电脑打开 JubaoDesk',
          'error'
        );
        return;
      }
    }
    if (matched?.quickPassword) {
      initiateConnect(item.id, matched.quickPassword, item.mode, matched.name);
      return;
    }
    setPwdPrompt({ remoteId: item.id, alias: item.alias, mode: item.mode });
    setPromptPwdValue('');
  };

  const filteredDevices = useMemo(() => {
    const q = devSearch.trim().toLowerCase();
    const qCompact = q.replace(/\s+/g, '');
    return devices
      .filter((d) => {
        if (devFilter === 'online' && !(d.mobileReady ?? d.isOnline)) return false;
        if (devFilter === 'quick' && !d.hasQuickAccess) return false;
        if (!q) return true;
        return (
          d.name.toLowerCase().includes(q) ||
          d.remoteId.replace(/\s+/g, '').includes(qCompact) ||
          (d.groupName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
  }, [devices, devSearch, devFilter]);

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devModal || submitting) return;
    const cleanId = devModal.remoteId.replace(/\D/g, '');
    if (cleanId.length < 6) {
      showToast('请输入有效的设备 ID', 'error');
      return;
    }
    const payload = {
      name: devModal.name.trim() || `设备 ${cleanId.slice(-4)}`,
      remoteId: cleanId,
      groupName: devModal.groupName.trim() || '我的设备',
      quickPassword: devModal.quickPassword.trim(),
    };
    setSubmitting(true);
    try {
      const res = devModal.editingId
        ? await apiRequest(`/api/v1/devices/${devModal.editingId}`, { method: 'PUT', body: payload })
        : await apiRequest('/api/v1/devices', { method: 'POST', body: payload });

      if (res.status === 401) {
        setDevModal(null);
        clearSessionState(true);
        return;
      }
      if (res.ok) {
        showToast(devModal.editingId ? '设备信息已更新' : '设备已添加到云端列表');
        setDevModal(null);
        fetchCloudData();
      } else {
        showToast(res.data.message || '保存失败，请稍后重试', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFavorite = async (d: ManagedDevice) => {
    if (submitting) return;
    triggerHaptic();
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/v1/devices/${d.id}`, {
        method: 'PUT',
        body: {
          name: d.name,
          groupName: d.groupName,
          isFavorite: !d.isFavorite,
        },
      });
      if (res.status === 401) {
        clearSessionState(true);
        return;
      }
      if (res.ok) {
        setDevices((prev) =>
          prev.map((item) => (item.id === d.id ? { ...item, isFavorite: !d.isFavorite } : item))
        );
      } else {
        showToast(res.data.message || '更新收藏状态失败，请重试', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDevice = async () => {
    if (!confirmDelete || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/v1/devices/${confirmDelete.id}`, { method: 'DELETE' });
      if (res.status === 401) {
        setConfirmDelete(null);
        clearSessionState(true);
        return;
      }
      if (res.ok) {
        showToast('设备已移除');
        setConfirmDelete(null);
        fetchCloudData();
      } else {
        showToast(res.data.message || '删除失败', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (newPwd.length < 6) {
      showToast('新密码至少需要 6 位', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token?: string }>('/api/v1/auth/change-password', {
        method: 'POST',
        body: { oldPassword: oldPwd, newPassword: newPwd },
      });
      if (res.status === 401) {
        setShowChangePwd(false);
        clearSessionState(true);
        return;
      }
      if (res.ok) {
        if (res.data.token) {
          setStoredToken(res.data.token);
        }
        showToast('密码已更新');
        setShowChangePwd(false);
        setOldPwd('');
        setNewPwd('');
        fetchCloudData();
      } else {
        showToast(res.data.message || '原密码不正确或修改失败', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeSession = async (id: number) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/v1/auth/sessions/${id}`, { method: 'DELETE' });
      if (res.status === 401) {
        clearSessionState(true);
        return;
      }
      if (res.ok) {
        showToast('已强制该设备下线');
        setSessions((prev) => prev.filter((s) => s.id !== id));
      } else {
        showToast(res.data.message || '操作失败', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    clearSessionState(false);
    showToast('已安全退出登录', 'info');
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    const res = await apiRequest<{ latestVersion?: string; downloadUrl?: string }>('/api/v1/version', { token: '' });
    setCheckingUpdate(false);
    if (res.ok && res.data.latestVersion) {
      const latest = res.data.latestVersion;
      if (compareSemver(latest, APP_VERSION) > 0) {
        setUpdateInfo({ text: `发现新版本 v${latest}`, downloadUrl: res.data.downloadUrl });
        showToast(`发现新版本 v${latest}`, 'info');
      } else {
        setUpdateInfo({ text: `当前已是最新版本 v${APP_VERSION}` });
        showToast(`当前已是最新版本 v${APP_VERSION}`);
      }
    } else {
      showToast('检查更新失败，请稍后重试', 'error');
    }
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#F4F7FC] text-slate-900 dark:bg-[#090D16] dark:text-slate-100">
      {/* Top Safe Header */}
      <header className="safe-top flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#0E1422]">
        <div className="flex items-center gap-2.5">
          <img src={logoImg} alt="JubaoDesk" className="h-8 w-8 rounded-xl object-contain" />
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[16px] font-bold tracking-tight text-slate-900 dark:text-white">
                JubaoDesk
              </span>
              <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-[#162544] dark:text-sky-300">
                免费版
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              安全高速远程桌面控制
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => updatePref('theme', prefs.theme === 'dark' ? 'light' : 'dark')}
            aria-label="切换主题"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 active:scale-95 dark:border-white/10 dark:bg-[#161F33] dark:text-slate-300"
          >
            {prefs.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => setTab('account')}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-blue-100 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 dark:border-sky-500/20 dark:bg-[#162544] dark:text-sky-300"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                {user.username.slice(0, 1).toUpperCase()}
              </span>
              <span className="max-w-[72px] truncate">{user.username}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAuth(true)}
              className="h-9 rounded-xl bg-[#2563EB] px-3 text-xs font-semibold text-white active:scale-95"
            >
              登录
            </button>
          )}
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto px-4 py-4">
        {/* TAB 1: REMOTE */}
        {tab === 'remote' && (
          <div className="mx-auto max-w-lg space-y-4">
            {/* Left-aligned segmented switcher: 控电脑 / 手机被控 */}
            <div className="flex items-center justify-start">
              <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200/80 bg-white p-1 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
                <button
                  type="button"
                  onClick={() => {
                    setRemoteSubTab('control');
                    triggerHaptic();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    remoteSubTab === 'control'
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>控电脑</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemoteSubTab('host');
                    triggerHaptic();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    remoteSubTab === 'host'
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>手机被控</span>
                </button>
              </div>
            </div>

            {remoteSubTab === 'host' ? (
              <MobileHostPanel
                user={user}
                onShowToast={showToast}
                onDeviceSynced={() => {
                  fetchCloudData().catch(() => {});
                }}
              />
            ) : (
              <>
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">控制远程设备</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  端到端加密
                </span>
              </div>

              {/* Mode Selector (Mobile supports desktop control & view-only) */}
              <div className="mt-3.5 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-[#090D16]">
                {(
                  [
                    { key: 'desktop', label: '远程控制', icon: Monitor },
                    { key: 'view', label: '仅查看', icon: Eye },
                  ] as const
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setMode(key);
                      triggerHaptic();
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors ${
                      mode === key
                        ? 'bg-white text-blue-600 shadow-xs dark:bg-[#1B2742] dark:text-sky-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              {/* ID & Password Inputs */}
              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                    对方设备 ID
                  </label>
                  <input
                    inputMode="numeric"
                    value={targetId}
                    onChange={(e) => setTargetId(formatDeviceId(e.target.value))}
                    placeholder="输入 9 位设备 ID，例如 391 265 621"
                    className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 font-mono text-[15px] tracking-wider text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                    访问密码（连接前自动预校验）
                  </label>
                  <input
                    type="password"
                    value={targetPwd}
                    onChange={(e) => setTargetPwd(e.target.value)}
                    placeholder="输入对方随机密码或固定密码"
                    className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-[14px] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white dark:placeholder:text-slate-500"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={connecting}
                onClick={() => initiateConnect(targetId, targetPwd, mode)}
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] text-[14px] font-semibold text-white shadow-md active:scale-[0.99] disabled:opacity-60"
              >
                <span>{connecting ? '正在校验并连接...' : '发起远程连接'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </section>

            {/* Recent Connections */}
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">最近的连接</h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  点击一键重连
                </span>
              </div>

              {recents.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  暂无最近连接记录，连接过的主机将自动展示在这里
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {recents.map((item) => {
                    const saved = devices.find((d) => d.remoteId.replace(/\D/g, '') === item.id);
                    const canConnect = saved ? (saved.mobileReady ?? saved.isOnline) : true;
                    const pcOnly = Boolean(saved && saved.isOnline && saved.mobileReady === false);
                    const isOffline = Boolean(saved && !canConnect);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={isOffline}
                        onClick={() => handleRecentTap(item)}
                        className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-3 text-left ${
                          isOffline
                            ? 'cursor-not-allowed border-slate-100 bg-slate-50/60 opacity-65 dark:border-white/5 dark:bg-[#0B1120]/60'
                            : 'border-slate-100 bg-slate-50 active:bg-blue-50 dark:border-white/5 dark:bg-[#0B1120] dark:active:bg-[#162544]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-[#162544] dark:text-sky-300">
                            <Laptop className="h-5 w-5" />
                            {saved && (
                              <span
                                className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#0B1120] ${
                                  canConnect ? 'bg-emerald-500' : pcOnly ? 'bg-amber-400' : 'bg-slate-400'
                                }`}
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-semibold text-slate-900 dark:text-white">
                                {saved?.name || item.alias}
                              </span>
                              {pcOnly ? (
                                <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                                  仅支持电脑端
                                </span>
                              ) : isOffline ? (
                                <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300">
                                  离线
                                </span>
                              ) : (
                                saved?.hasQuickAccess && (
                                  <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                                    免密
                                  </span>
                                )
                              )}
                            </div>
                            <div className="font-mono text-[11.5px] text-slate-500 dark:text-slate-400">
                              {formatDeviceId(item.id)} · {item.lastConnectedAt}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-xs font-semibold ${
                            isOffline
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-blue-600 dark:text-sky-400'
                          }`}
                        >
                          {pcOnly ? '仅电脑端' : isOffline ? '离线' : '连接 →'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
              </>
            )}
          </div>
        )}

        {/* TAB 2: DEVICES */}
        {tab === 'devices' && (
          <div className="mx-auto max-w-lg space-y-3.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={devSearch}
                  onChange={(e) => setDevSearch(e.target.value)}
                  placeholder="搜索设备名称 / ID / 分组"
                  className="h-11 w-full rounded-2xl border border-slate-200 bg-white pr-3 pl-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#11192B] dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    setShowAuth(true);
                    return;
                  }
                  setDevModal({ name: '', remoteId: '', groupName: '我的电脑', quickPassword: '' });
                }}
                className="flex h-11 shrink-0 items-center gap-1 rounded-2xl bg-[#2563EB] px-3.5 text-xs font-semibold text-white active:scale-95"
              >
                <Plus className="h-4 w-4" />
                添加
              </button>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center justify-between">
              <div className="flex gap-1.5">
                {(
                  [
                    { key: 'all', label: `全部 (${devices.length})` },
                    { key: 'online', label: '在线' },
                    { key: 'quick', label: '快捷免密' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setDevFilter(f.key)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-medium ${
                      devFilter === f.key
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-[#11192B] dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={fetchCloudData}
                className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${devicesLoading ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>

            {!user ? (
              <div className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center dark:border-white/10 dark:bg-[#11192B]">
                <Laptop className="mx-auto h-10 w-10 text-blue-600 dark:text-sky-400" />
                <h3 className="mt-3 text-[15px] font-bold text-slate-900 dark:text-white">
                  登录账号同步您的设备
                </h3>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  在电脑端与手机端登录同一账号，随时一键免密直连所有常用主机
                </p>
                <button
                  type="button"
                  onClick={() => setShowAuth(true)}
                  className="mt-4 h-11 rounded-2xl bg-[#2563EB] px-6 text-xs font-semibold text-white"
                >
                  立即登录 / 注册
                </button>
              </div>
            ) : devicesError && devices.length === 0 ? (
              <div className="rounded-3xl border border-rose-200/80 bg-white p-8 text-center dark:border-rose-500/25 dark:bg-[#11192B]">
                <AlertCircle className="mx-auto h-9 w-9 text-rose-500 dark:text-rose-400" />
                <div className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">
                  无法获取设备列表
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{devicesError}</p>
                <button
                  type="button"
                  onClick={fetchCloudData}
                  className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-2xl bg-[#2563EB] px-5 text-xs font-semibold text-white active:scale-95"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${devicesLoading ? 'animate-spin' : ''}`} />
                  重新加载
                </button>
              </div>
            ) : filteredDevices.length === 0 ? (
              <div className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#11192B] dark:text-slate-400">
                暂无匹配的托管设备，点击右上角「+ 添加」录入主机
              </div>
            ) : (
              <div className="space-y-2.5">
                {devicesError && (
                  <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
                    <span className="truncate">{devicesError}</span>
                    <button
                      type="button"
                      onClick={fetchCloudData}
                      className="ml-2 shrink-0 font-semibold underline"
                    >
                      重试
                    </button>
                  </div>
                )}
                {filteredDevices.map((d) => {
                  const canConnect = d.mobileReady ?? d.isOnline;
                  const pcOnly = d.isOnline && d.mobileReady === false;
                  return (
                  <div
                    key={d.id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs dark:border-white/10 dark:bg-[#11192B]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-[#162544] dark:text-sky-300">
                          <Laptop className="h-5 w-5" />
                          <span
                            className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-[#11192B] ${
                              canConnect ? 'bg-emerald-500' : pcOnly ? 'bg-amber-400' : 'bg-slate-400'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[14px] font-semibold text-slate-900 dark:text-white">
                              {d.name}
                            </span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-white/10 dark:text-slate-300">
                              {d.groupName || '默认分组'}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                canConnect
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  : pcOnly
                                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                              }`}
                            >
                              {canConnect ? '在线' : pcOnly ? '仅支持电脑端' : '离线'}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                            {formatDeviceId(d.remoteId)}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleToggleFavorite(d)}
                        className="p-1.5 text-slate-500 disabled:opacity-40 dark:text-slate-400"
                        aria-label="收藏"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            d.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-white/5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDevModal({
                              editingId: d.id,
                              name: d.name,
                              remoteId: formatDeviceId(d.remoteId),
                              groupName: d.groupName || '我的电脑',
                              quickPassword: d.quickPassword || '',
                            })
                          }
                          className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:border-white/10 dark:text-slate-300"
                        >
                          <Edit3 className="h-3 w-3" />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(d)}
                          className="flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-600 dark:border-white/10 dark:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                          删除
                        </button>
                      </div>

                      {canConnect ? (
                        <button
                          type="button"
                          onClick={() =>
                            initiateConnect(d.remoteId, d.quickPassword || '', 'desktop', d.name)
                          }
                          className="flex items-center gap-1 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white active:scale-95"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          {d.hasQuickAccess ? '快速连接' : '连接'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="flex cursor-not-allowed items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400"
                        >
                          {pcOnly ? '仅支持电脑端' : '设备离线'}
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ACCOUNT */}
        {tab === 'account' && (
          <div className="mx-auto max-w-lg space-y-4">
            {!user ? (
              <div className="rounded-3xl border border-slate-200/80 bg-white p-8 text-center dark:border-white/10 dark:bg-[#11192B]">
                <UserCircle2 className="mx-auto h-12 w-12 text-blue-600 dark:text-sky-400" />
                <h3 className="mt-3 text-[16px] font-bold text-slate-900 dark:text-white">
                  登录您的 JubaoDesk 账号
                </h3>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  支持邮箱验证码注册、密码找回、跨设备列表同步与安全会话管理
                </p>
                <button
                  type="button"
                  onClick={() => setShowAuth(true)}
                  className="mt-5 h-11 w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white"
                >
                  登录 / 免费注册
                </button>
              </div>
            ) : (
              <>
                <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-lg font-bold text-white">
                      {user.username.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-bold text-slate-900 dark:text-white">
                        {user.username}
                      </div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {user.email}
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      永久免费
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowChangePwd(true)}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-[#0B1120] dark:text-slate-200"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      修改密码
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      退出登录
                    </button>
                  </div>
                </section>

                {/* Sub-tabs: Sessions / Reports */}
                <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
                  <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-[#090D16]">
                    <button
                      type="button"
                      onClick={() => setAccountSubTab('sessions')}
                      className={`rounded-xl py-2 text-xs font-semibold ${
                        accountSubTab === 'sessions'
                          ? 'bg-white text-blue-600 shadow-xs dark:bg-[#1B2742] dark:text-sky-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      在线设备 ({sessions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountSubTab('reports')}
                      className={`rounded-xl py-2 text-xs font-semibold ${
                        accountSubTab === 'reports'
                          ? 'bg-white text-blue-600 shadow-xs dark:bg-[#1B2742] dark:text-sky-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      连接记录 ({reports.length})
                    </button>
                  </div>

                  {accountSubTab === 'sessions' ? (
                    <div className="mt-3 space-y-2">
                      {sessions.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">暂无活跃会话</div>
                      ) : (
                        sessions.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-white/5 dark:bg-[#0B1120]"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                                <Smartphone className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                                <span className="truncate">{s.deviceName || '客户端设备'}</span>
                                {s.isCurrent && (
                                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-700 dark:bg-sky-500/20 dark:text-sky-300">
                                    本机
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                {s.country || ''} {s.city || ''} · {s.osInfo || ''}
                              </div>
                            </div>
                            {!s.isCurrent && (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleRevokeSession(s.id)}
                                className="shrink-0 rounded-xl border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-600 disabled:opacity-50 dark:border-rose-500/30 dark:text-rose-400"
                              >
                                下线
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {reports.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">暂无连接记录</div>
                      ) : (
                        reports.slice(0, 20).map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-white/5 dark:bg-[#0B1120]"
                          >
                            <div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                {r.target_name || formatDeviceId(r.target_device_id)}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                <Clock className="h-3 w-3" />
                                {r.created_at}
                              </div>
                            </div>
                            <span className="rounded-lg bg-blue-50 px-2 py-1 text-[10.5px] font-medium text-blue-600 dark:bg-[#162544] dark:text-sky-300">
                              {r.mode === 'file' ? '文件' : r.mode === 'view' ? '查看' : '远控'}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {/* TAB 4: SETTINGS */}
        {tab === 'settings' && (
          <div className="mx-auto max-w-lg space-y-4">
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
              <h3 className="text-[13px] font-bold text-slate-500 dark:text-slate-400">界面与操控</h3>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-white/5">
                <div className="flex items-center justify-between py-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                      外观主题
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                      自由切换白天亮色与黑夜深色风格
                    </div>
                  </div>
                  <div className="flex rounded-xl bg-slate-100 p-0.5 dark:bg-[#090D16]">
                    {(['light', 'dark'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => updatePref('theme', t)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          prefs.theme === t
                            ? 'bg-white text-blue-600 shadow-xs dark:bg-[#1B2742] dark:text-sky-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {t === 'light' ? '亮色' : '黑夜'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                      触控操控模式
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                      触控板滑移精准，直接点击响应快
                    </div>
                  </div>
                  <div className="flex rounded-xl bg-slate-100 p-0.5 dark:bg-[#090D16]">
                    {(['touchpad', 'direct'] as const).map((tm) => (
                      <button
                        key={tm}
                        type="button"
                        onClick={() => updatePref('touchMode', tm)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          prefs.touchMode === tm
                            ? 'bg-white text-blue-600 shadow-xs dark:bg-[#1B2742] dark:text-sky-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {tm === 'touchpad' ? '触控板' : '直点'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                      画面质量偏好
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                      按移动网络带宽自动平衡清晰度与帧率
                    </div>
                  </div>
                  <div className="flex rounded-xl bg-slate-100 p-0.5 dark:bg-[#090D16]">
                    {(
                      [
                        { k: 'auto', l: '自动' },
                        { k: 'best', l: '高清' },
                        { k: 'speed', l: '流畅' },
                      ] as const
                    ).map((q) => (
                      <button
                        key={q.k}
                        type="button"
                        onClick={() => updatePref('displayQuality', q.k)}
                        className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                          prefs.displayQuality === q.k
                            ? 'bg-white text-blue-600 shadow-xs dark:bg-[#1B2742] dark:text-sky-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {q.l}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                      按键触感反馈
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                      操作与连接时触发轻微震动反馈
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updatePref('haptics', !prefs.haptics)}
                    className={`h-7 w-12 rounded-full p-0.5 transition-colors ${
                      prefs.haptics ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block h-6 w-6 rounded-full bg-white shadow-xs transition-transform ${
                        prefs.haptics ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
              <h3 className="text-[13px] font-bold text-slate-500 dark:text-slate-400">关于与社区</h3>
              <div className="mt-3 space-y-2.5">
                <a
                  href="https://t.me/jubaodesk"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs font-semibold text-blue-700 dark:border-sky-500/20 dark:bg-[#162544] dark:text-sky-300"
                >
                  <span className="flex items-center gap-2">
                    <Send className="h-4 w-4" />
                    加入 Telegram 官方交流群
                  </span>
                  <span>前往 →</span>
                </a>

                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={handleCheckUpdate}
                  className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-[#0B1120] dark:text-slate-200"
                >
                  <span>当前版本 v{APP_VERSION}</span>
                  <span className="text-blue-600 dark:text-sky-400">
                    {checkingUpdate ? '检查中...' : '检查更新'}
                  </span>
                </button>
                {updateInfo && (
                  <div className="flex items-center justify-between px-1 text-[11.5px] text-emerald-700 dark:text-emerald-400">
                    <span>{updateInfo.text}</span>
                    {updateInfo.downloadUrl && (
                      <a
                        href={updateInfo.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-blue-600 underline dark:text-sky-400"
                      >
                        <span>前往下载</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Bottom 4-Tab Navigation Bar */}
      <nav className="safe-bottom grid shrink-0 grid-cols-4 border-t border-slate-200/80 bg-white px-2 pt-2 pb-2 dark:border-white/10 dark:bg-[#0E1422]">
        {(
          [
            { key: 'remote', label: '远程', icon: Monitor },
            { key: 'devices', label: '设备', icon: Laptop },
            { key: 'account', label: '账号', icon: UserCircle2 },
            { key: 'settings', label: '设置', icon: Settings },
          ] as const
        ).map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                triggerHaptic();
              }}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[11px] font-semibold transition-colors ${
                active
                  ? 'text-blue-600 dark:text-sky-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Auth Sheet */}
      {showAuth && (
        <MobileAuthSheet
          onClose={() => setShowAuth(false)}
          onSuccess={(u) => {
            setUser(u);
            fetchCloudData();
          }}
          onToast={showToast}
        />
      )}

      {/* Active Remote Session */}
      {activeRemote && (
        <MobileRemoteSession
          remoteId={activeRemote.remoteId}
          alias={activeRemote.alias}
          mode={activeRemote.mode}
          sessionTicket={activeRemote.sessionTicket}
          displayQuality={prefs.displayQuality}
          touchMode={prefs.touchMode}
          onChangeQuality={(q) => updatePref('displayQuality', q)}
          onReconnect={async () => {
            const res = await apiRequest<{
              verified?: boolean | null;
              sessionTicket?: string;
              hostOnline?: boolean;
            }>('/api/v1/devices/verify-password', {
              method: 'POST',
              body: {
                remoteId: activeRemote.remoteId,
                passwordHash: activeRemote.passwordHash,
                mode: activeRemote.mode,
              },
            });
            if (!res.ok || res.data.verified === false || res.data.hostOnline === false || !res.data.sessionTicket) {
              return null;
            }
            const freshTicket = res.data.sessionTicket;
            setActiveRemote((prev) => (prev ? { ...prev, sessionTicket: freshTicket } : null));
            return freshTicket;
          }}
          onDisconnect={() => {
            setActiveRemote(null);
            showToast('已断开远程会话');
          }}
          onToast={showToast}
        />
      )}

      {/* Password Prompt Modal */}
      {pwdPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const p = pwdPrompt;
              setPwdPrompt(null);
              initiateConnect(p.remoteId, promptPwdValue, p.mode, p.alias);
            }}
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#11192B]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">输入访问密码</h3>
              <button type="button" onClick={() => setPwdPrompt(null)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              目标主机：{pwdPrompt.alias} ({formatDeviceId(pwdPrompt.remoteId)})
            </p>
            <input
              required
              autoFocus
              type="password"
              value={promptPwdValue}
              onChange={(e) => setPromptPwdValue(e.target.value)}
              placeholder="输入对方随机密码或固定密码"
              className="mt-4 h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
            />
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setPwdPrompt(null)}
                className="h-11 flex-1 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300"
              >
                取消
              </button>
              <button
                type="submit"
                className="h-11 flex-1 rounded-2xl bg-[#2563EB] text-xs font-semibold text-white"
              >
                验证并连接
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Device Modal */}
      {devModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4">
          <form
            onSubmit={handleSaveDevice}
            className="safe-bottom w-full max-w-md rounded-t-3xl border border-slate-200 bg-white px-5 pt-5 pb-6 shadow-2xl sm:rounded-3xl dark:border-white/10 dark:bg-[#11192B]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                {devModal.editingId ? '编辑设备' : '添加远程设备'}
              </h3>
              <button type="button" onClick={() => setDevModal(null)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <input
                required
                value={devModal.name}
                onChange={(e) => setDevModal({ ...devModal, name: e.target.value })}
                placeholder="设备备注名称（如 办公室主机）"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
              />
              <input
                required
                disabled={Boolean(devModal.editingId)}
                inputMode="numeric"
                value={devModal.remoteId}
                onChange={(e) => setDevModal({ ...devModal, remoteId: formatDeviceId(e.target.value) })}
                placeholder="9 位设备 ID"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
              />
              <input
                value={devModal.groupName}
                onChange={(e) => setDevModal({ ...devModal, groupName: e.target.value })}
                placeholder="所属分组（如 我的电脑）"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
              />
              <input
                type="password"
                value={devModal.quickPassword}
                onChange={(e) => setDevModal({ ...devModal, quickPassword: e.target.value })}
                placeholder="快捷访问固定密码（可选，填后支持一键免密）"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="mt-5 h-12 w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting ? '正在保存...' : '保存设备'}
            </button>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xs rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#11192B]">
            <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">确认移除设备？</h3>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              移除「{confirmDelete.name}」后将从云端设备列表中删除，可随时重新添加。
            </p>
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="h-10 flex-1 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300"
              >
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleDeleteDevice}
                className="h-10 flex-1 rounded-xl bg-rose-600 text-xs font-semibold text-white disabled:opacity-50"
              >
                {submitting ? '移除中...' : '确认移除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showChangePwd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#11192B]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-slate-900 dark:text-white">修改登录密码</h3>
              <button type="button" onClick={() => setShowChangePwd(false)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <input
                required
                type="password"
                value={oldPwd}
                onChange={(e) => setOldPwd(e.target.value)}
                placeholder="输入当前原密码"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
              />
              <input
                required
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="输入新密码（至少 6 位）"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="mt-4 h-11 w-full rounded-2xl bg-[#2563EB] text-xs font-semibold text-white disabled:opacity-50"
            >
              {submitting ? '正在保存...' : '确认修改'}
            </button>
          </form>
        </div>
      )}

      {/* iOS Real-time Laser Guidance Overlay */}
      <IosLaserOverlay />

      {/* Toast */}
      {toast && (
        <div className="pointer-events-none fixed right-4 bottom-24 left-4 z-50 flex justify-center">
          <div className="flex items-center gap-2 rounded-2xl bg-slate-900/95 px-4 py-2.5 text-xs font-medium text-white shadow-xl dark:bg-white dark:text-slate-900">
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 dark:text-rose-600" />
            ) : toast.type === 'info' ? (
              <Info className="h-4 w-4 shrink-0 text-sky-400 dark:text-blue-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 dark:text-emerald-600" />
            )}
            <span>{toast.msg}</span>
          </div>
        </div>
      )}
    </div>
  );
}
