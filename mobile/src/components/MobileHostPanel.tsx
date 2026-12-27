import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import {
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Settings,
  Radio,
  Power,
  KeyRound,
  Crosshair,
} from 'lucide-react';
import { JubaoDeskAndroidHost } from 'jubaodesk-android-host';
import { JubaoDeskIosHost } from 'jubaodesk-ios-host';
import { API_BASE, APP_VERSION, apiRequest, formatDeviceId } from '../lib/api';
import {
  loadHostIdentity,
  saveHostIdentity,
  generateRandomHostPassword,
  getEffectiveHostPassword,
  getHostPasswordHash,
  detectMobilePlatform,
  getMobileDeviceLabel,
  type MobileHostIdentity,
} from '../lib/hostIdentity';
import type { AuthUser } from '../types';

interface Props {
  user: AuthUser | null;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onDeviceSynced?: () => void;
}

function toWsBase(httpBase: string): string {
  const clean = httpBase.replace(/\/+$/, '');
  if (clean.startsWith('https://')) return `wss://${clean.slice(8)}`;
  if (clean.startsWith('http://')) return `ws://${clean.slice(7)}`;
  return clean;
}

async function safeHaptic() {
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // web fallback
  }
}

export const MobileHostPanel: React.FC<Props> = ({ user, onShowToast, onDeviceSynced }) => {
  const platform = detectMobilePlatform();
  const isAndroid = platform === 'android';
  const isIos = platform === 'ios';

  const [identity, setIdentity] = useState<MobileHostIdentity>(() => loadHostIdentity());
  const [showPwd, setShowPwd] = useState(true);
  const [editingFixed, setEditingFixed] = useState(false);
  const [fixedDraft, setFixedDraft] = useState(identity.fixedPassword);

  const [accessibilityEnabled, setAccessibilityEnabled] = useState(false);
  const [hosting, setHosting] = useState(false);
  const [controlling, setControlling] = useState(false);
  const [controllerName, setControllerName] = useState('');
  const [busy, setBusy] = useState(false);

  const syncedSelfRef = useRef(false);
  const identityRef = useRef(identity);
  identityRef.current = identity;

  const effectivePwd = getEffectiveHostPassword(identity);

  const refreshNativeStatus = useCallback(async () => {
    if (isAndroid) {
      try {
        const st = await JubaoDeskAndroidHost.getStatus();
        setAccessibilityEnabled(Boolean(st.accessibilityEnabled));
        setHosting(Boolean(st.hosting));
        setControlling(Boolean(st.controlling));
        setControllerName(st.controllerName || '');
      } catch {
        // ignore in browser preview
      }
      return;
    }
    if (isIos) {
      try {
        const st = await JubaoDeskIosHost.getStatus();
        setHosting(Boolean(st.broadcasting));
        setControlling(Boolean(st.controlling));
        setControllerName(st.controllerName || '');
      } catch {
        // ignore in browser preview
      }
    }
  }, [isAndroid, isIos]);

  // Subscribe to native Android / iOS host state events & foreground visibility refresh
  useEffect(() => {
    refreshNativeStatus();
    let removeListener: (() => void) | null = null;
    if (isAndroid) {
      JubaoDeskAndroidHost.addListener('hostStateChange', (ev) => {
        setHosting(Boolean(ev.hosting));
        setControlling(Boolean(ev.controlling));
        setControllerName(ev.controllerName || '');
        if (ev.error) {
          onShowToast(ev.error, 'error');
        }
      })
        .then((handle) => {
          removeListener = () => {
            handle.remove().catch(() => {});
          };
        })
        .catch(() => {});
    } else if (isIos) {
      JubaoDeskIosHost.addListener('hostStateChange', (ev) => {
        setHosting(Boolean(ev.broadcasting ?? ev.hosting));
        setControlling(Boolean(ev.controlling));
        setControllerName(ev.controllerName || '');
        if (ev.error) {
          onShowToast(ev.error, 'error');
        }
      })
        .then((handle) => {
          removeListener = () => {
            handle.remove().catch(() => {});
          };
        })
        .catch(() => {});
    }

    const onVis = () => {
      if (!document.hidden) {
        refreshNativeStatus();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      removeListener?.();
    };
  }, [isAndroid, isIos, refreshNativeStatus, onShowToast]);

  const sendCloudHeartbeat = useCallback(
    async (idObj: MobileHostIdentity, alsoSyncSelf = false) => {
      const deviceType = isAndroid ? 'android' : isIos ? 'ios' : 'android';
      const osName = isAndroid ? 'Android' : isIos ? 'iOS' : 'Android';
      const hostname = getMobileDeviceLabel(platform);
      const passwordHash = await getHostPasswordHash(idObj);

      const hbRes = await apiRequest('/api/v1/devices/heartbeat', {
        method: 'POST',
        body: {
          remoteId: idObj.deviceId,
          hostname,
          osName,
          deviceType,
          version: APP_VERSION,
          passwordHash,
          hostSecret: idObj.hostSecret,
        },
      });

      if (alsoSyncSelf && user && !syncedSelfRef.current) {
        syncedSelfRef.current = true;
        const syncRes = await apiRequest('/api/v1/devices/sync-self', {
          method: 'POST',
          body: {
            remoteId: idObj.deviceId,
            hostname,
            osName,
            deviceType,
            syncQuickPassword: idObj.useFixedPassword,
            quickPassword: idObj.useFixedPassword ? idObj.fixedPassword : '',
          },
        });
        if (syncRes.ok) {
          onDeviceSynced?.();
        } else {
          syncedSelfRef.current = false;
        }
      }
      return hbRes.ok;
    },
    [isAndroid, isIos, platform, user, onDeviceSynced]
  );

  // Periodic 30s cloud heartbeat while hosting is active
  useEffect(() => {
    if (!hosting) {
      syncedSelfRef.current = false;
      return;
    }
    sendCloudHeartbeat(identityRef.current, true).catch(() => {});
    const timer = window.setInterval(() => {
      sendCloudHeartbeat(identityRef.current, false).catch(() => {});
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [hosting, sendCloudHeartbeat]);

  const handleCopy = async (text: string, label: string) => {
    await safeHaptic();
    try {
      await Clipboard.write({ string: text });
    } catch {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // ignore
      }
    }
    onShowToast(`已复制${label}`, 'success');
  };

  const handleRefreshTempPassword = async () => {
    await safeHaptic();
    const next: MobileHostIdentity = {
      ...identity,
      tempPassword: generateRandomHostPassword(8),
      useFixedPassword: false,
    };
    saveHostIdentity(next);
    setIdentity(next);
    if (hosting) {
      sendCloudHeartbeat(next, false).catch(() => {});
    }
    onShowToast('随机访问密码已刷新', 'success');
  };

  const handleSaveFixedPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = fixedDraft.trim();
    if (cleaned.length < 6) {
      onShowToast('固定访问密码至少需要 6 位字符', 'error');
      return;
    }
    await safeHaptic();
    const next: MobileHostIdentity = {
      ...identity,
      fixedPassword: cleaned,
      useFixedPassword: true,
    };
    saveHostIdentity(next);
    setIdentity(next);
    setEditingFixed(false);
    if (hosting) {
      syncedSelfRef.current = false;
      sendCloudHeartbeat(next, true).catch(() => {});
    }
    onShowToast('固定访问密码已生效', 'success');
  };

  const handleDisableFixedPassword = async () => {
    await safeHaptic();
    const next: MobileHostIdentity = {
      ...identity,
      useFixedPassword: false,
    };
    saveHostIdentity(next);
    setIdentity(next);
    setEditingFixed(false);
    if (hosting) {
      sendCloudHeartbeat(next, false).catch(() => {});
    }
    onShowToast('已切回随机访问密码', 'info');
  };

  const handleOpenAccessibility = async () => {
    await safeHaptic();
    try {
      await JubaoDeskAndroidHost.openAccessibilitySettings();
      onShowToast('请在系统列表中找到「JubaoDesk 远程协助操控服务」并开启', 'info');
    } catch {
      onShowToast('请在系统设置 → 无障碍中开启 JubaoDesk 服务', 'error');
    }
  };

  const handleToggleAndroidHost = async () => {
    if (busy) return;
    await safeHaptic();
    setBusy(true);
    try {
      if (hosting) {
        await JubaoDeskAndroidHost.stopHost();
        setHosting(false);
        setControlling(false);
        setControllerName('');
        onShowToast('已停止屏幕共享与远程被控', 'info');
        return;
      }

      // Register passwordHash + hostSecret on backend BEFORE opening WSS host socket
      const hbOk = await sendCloudHeartbeat(identity, true);
      if (!hbOk) {
        onShowToast('无法连接云端信令服务，请检查网络后重试', 'error');
        return;
      }

      const res = await JubaoDeskAndroidHost.startHost({
        wsBase: toWsBase(API_BASE),
        deviceId: identity.deviceId,
        hostSecret: identity.hostSecret,
        quality: 'auto',
        appVersion: APP_VERSION,
      });

      if (res.ok && res.hosting) {
        setHosting(true);
        onShowToast('本机已上线，电脑端输入 ID 与密码即可连接控制', 'success');
      } else {
        onShowToast(res.message || '未授予屏幕共享权限', 'error');
      }
    } catch {
      onShowToast('启动屏幕共享失败，请确认已允许通知与录屏权限', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleIosHost = async () => {
    if (busy) return;
    await safeHaptic();
    setBusy(true);
    try {
      if (hosting) {
        await JubaoDeskIosHost.stopHost();
        setHosting(false);
        setControlling(false);
        setControllerName('');
        onShowToast('已停止 iOS 屏幕共享', 'info');
        return;
      }

      const hbOk = await sendCloudHeartbeat(identity, true);
      if (!hbOk) {
        onShowToast('无法连接云端信令服务，请检查网络后重试', 'error');
        return;
      }

      const prep = await JubaoDeskIosHost.prepareHost({
        wsBase: toWsBase(API_BASE),
        deviceId: identity.deviceId,
        hostSecret: identity.hostSecret,
        quality: 'auto',
        appVersion: APP_VERSION,
      });
      if (!prep.ok) {
        onShowToast('当前环境未初始化 iOS 屏幕共享插件', 'error');
        return;
      }

      const pick = await JubaoDeskIosHost.openBroadcastPicker();
      if (pick.ok) {
        onShowToast('请在系统弹窗中点击「开始直播」开启屏幕共享', 'info');
      } else {
        onShowToast('无法调起系统屏幕共享选择器，请从控制中心长按录屏选择 JubaoDesk', 'error');
      }
    } catch {
      onShowToast('开启 iOS 屏幕共享失败，请重试', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStopActiveHost = () => {
    if (isIos) return handleToggleIosHost();
    return handleToggleAndroidHost();
  };

  return (
    <div className="space-y-4">
      {/* Active Remote Control Banner */}
      {controlling && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-600 px-4 py-3 text-white shadow-md">
          <div className="flex min-w-0 items-center gap-2.5">
            <Radio className="h-4 w-4 shrink-0 animate-pulse" />
            <div className="min-w-0">
              <div className="truncate text-xs font-bold">
                {isIos
                  ? `正在向 ${controllerName || 'Windows 电脑'} 共享画面`
                  : `正在被 ${controllerName || 'Windows 电脑'} 控制`}
              </div>
              <div className="text-[11px] text-emerald-100">实时加密屏幕共享进行中</div>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleStopActiveHost}
            className="shrink-0 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs active:scale-95"
          >
            立即断开被控
          </button>
        </div>
      )}

      {/* Local Identity Card (ID & Password) */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">本机被控信息</h2>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              hosting
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {hosting ? '在线等待连接' : '未开启被控'}
          </span>
        </div>

        {/* 9-Digit Device ID */}
        <div className="mt-3.5 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#090E1A]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              本机设备 ID（电脑端输入此 ID 连接）
            </span>
            <button
              type="button"
              onClick={() => handleCopy(identity.deviceId, '设备 ID')}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 active:scale-95 dark:bg-blue-500/20 dark:text-sky-300"
            >
              <Copy className="h-3 w-3" />
              复制
            </button>
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tracking-widest text-slate-900 dark:text-white">
            {formatDeviceId(identity.deviceId)}
          </div>
        </div>

        {/* Access Password */}
        <div className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#090E1A]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {identity.useFixedPassword ? '固定访问密码' : '随机访问密码'}
              </span>
              {identity.useFixedPassword && (
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-500/20 dark:text-sky-300">
                  已启用固定
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? '隐藏密码' : '显示密码'}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-200/70 text-slate-700 dark:bg-white/10 dark:text-slate-200"
              >
                {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleRefreshTempPassword}
                title="刷新随机密码"
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-200/70 text-slate-700 dark:bg-white/10 dark:text-slate-200"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleCopy(effectivePwd, '访问密码')}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/20 dark:text-sky-300"
              >
                <Copy className="h-3 w-3" />
                复制
              </button>
            </div>
          </div>

          <div className="mt-1.5 flex items-center justify-between">
            <span className="font-mono text-lg font-bold tracking-wider text-slate-900 dark:text-white">
              {showPwd ? effectivePwd : '••••••••'}
            </span>
            <button
              type="button"
              onClick={() => {
                setFixedDraft(identity.fixedPassword);
                setEditingFixed((v) => !v);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-sky-400"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {identity.useFixedPassword ? '修改固定密码' : '设置固定密码'}
            </button>
          </div>

          {editingFixed && (
            <form onSubmit={handleSaveFixedPassword} className="mt-3 space-y-2 border-t border-slate-200/80 pt-3 dark:border-white/10">
              <input
                type="password"
                value={fixedDraft}
                onChange={(e) => setFixedDraft(e.target.value)}
                placeholder="输入至少 6 位自定义固定密码"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-white/10 dark:bg-[#11192B] dark:text-white"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#2563EB] py-2 text-xs font-semibold text-white"
                >
                  保存并启用
                </button>
                {identity.useFixedPassword && (
                  <button
                    type="button"
                    onClick={handleDisableFixedPassword}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-white/15 dark:bg-transparent dark:text-slate-200"
                  >
                    切回随机
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Platform-Specific Host Controls */}
      {isAndroid ? (
        <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#11192B]">
          <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">Android 全控权限引导</h3>

          {/* Step 1: Accessibility Permission */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#090E1A]">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                  1
                </span>
                <span className="text-xs font-bold text-slate-900 dark:text-white">无障碍控制权限</span>
                {accessibilityEnabled ? (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    已开启
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                    <AlertCircle className="h-3 w-3" />
                    未开启
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                开启后电脑端可远程点击、滑动、返回及输入文字；未开启时仅可观看画面。
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenAccessibility}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 active:scale-95 dark:border-white/15 dark:bg-[#1B2742] dark:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              {accessibilityEnabled ? '去管理' : '去开启'}
            </button>
          </div>

          {/* Step 2: Screen Capture & Hosting Switch */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#090E1A]">
            <div className="flex items-center gap-1.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                2
              </span>
              <span className="text-xs font-bold text-slate-900 dark:text-white">开启屏幕共享与允许被控</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              开启后将以前台服务常驻后台，切回桌面或第三方应用期间画面与控屏均不会中断。
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleAndroidHost}
              className={`mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white shadow-md transition-transform active:scale-[0.99] disabled:opacity-60 ${
                hosting ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#2563EB] hover:bg-blue-500'
              }`}
            >
              <Power className="h-4 w-4" />
              <span>
                {busy ? '处理中...' : hosting ? '停止共享并关闭被控' : '开启屏幕共享与允许被控'}
              </span>
            </button>
          </div>
        </section>
      ) : isIos ? (
        <section className="rounded-3xl border border-sky-200/80 bg-white p-4 shadow-xs dark:border-sky-500/20 dark:bg-[#11192B]">
          <div className="flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-rose-500" />
            <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">
              iOS 高清屏幕共享 · 激光指引
            </h3>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            iOS 受系统沙盒限制支持高清看屏 + 电脑端实时红色激光指引；共享期间顶部显示系统红条，随时可一键停止。
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleIosHost}
            className={`mt-3.5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white shadow-md transition-transform active:scale-[0.99] disabled:opacity-60 ${
              hosting ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#2563EB] hover:bg-blue-500'
            }`}
          >
            <Power className="h-4 w-4" />
            <span>
              {busy ? '处理中...' : hosting ? '停止共享' : '开启 iOS 屏幕共享与被控'}
            </span>
          </button>
        </section>
      ) : (
        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 text-xs text-slate-600 shadow-xs dark:border-white/10 dark:bg-[#11192B] dark:text-slate-300">
          请在 Android 或 iOS 客户端内使用「手机被控」功能。本页已为您生成并保存本机 9 位设备 ID 与访问密码。
        </section>
      )}
    </div>
  );
};
