import React, { useEffect, useState } from 'react';
import {
  Sliders,
  ShieldCheck,
  Monitor,
  Wifi,
  Info,
  Sun,
  Moon,
  RefreshCw,
  Send,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import type { AppPreferences } from '../types';

type SettingsSection = 'general' | 'security' | 'remote' | 'network' | 'about';

interface Props {
  hostname: string;
  version: string;
  theme: 'light' | 'dark';
  autoLaunch: boolean;
  checkingUpdate: boolean;
  quickAccessEnabled: boolean;
  onToggleTheme: () => void;
  onToggleAutoLaunch: () => void;
  onCheckUpdate: () => void;
  onRefreshPassword: () => Promise<void>;
  onGoRemote: () => void;
  onToast: (msg: string) => void;
}

const DEFAULT_PREFS: AppPreferences = {
  closeToTray: true,
  randomPasswordLength: 8,
  refreshPwdAfterSession: false,
  lockAfterSessionEnd: false,
  accessControl: 'full',
  allowClipboard: true,
  allowFileTransfer: true,
  allowedIds: '',
  directLanAccess: false,
  displayQuality: 'auto',
  viewStyle: 'adaptive',
  startFullscreen: true,
  fpsLimit: 60,
  codecPreference: 'vp9',
  proxyMode: 'none',
  proxyAddress: '',
  removeRemoteWallpaper: false,
  showRemoteCursor: true,
  enableAudio: true,
  hardwareCodec: false,
  telemetryOptIn: true,
};

const SECTIONS: { key: SettingsSection; label: string; desc: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'general', label: '常规与外观', desc: '启动、托盘行为与主题皮肤', icon: Sliders },
  { key: 'security', label: '安全与访问控制', desc: '传入权限与随机密码强度', icon: ShieldCheck },
  { key: 'remote', label: '远程控制与画质', desc: '清晰度、光标、壁纸与编解码', icon: Monitor },
  { key: 'network', label: '网络与音频', desc: '局域网直连与远程声音传输', icon: Wifi },
  { key: 'about', label: '隐私与关于', desc: '版本更新、诊断偏好与交流群', icon: Info },
];

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-50 ${
        checked
          ? 'border-blue-600 bg-blue-600 dark:border-sky-500 dark:bg-sky-500'
          : 'border-slate-300 bg-slate-200 dark:border-white/15 dark:bg-white/10'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

function SettingRow({
  title,
  description,
  control,
}: {
  title: string;
  description: string;
  control: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-slate-100 py-4 last:border-b-0 dark:border-white/[0.06]">
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">{title}</div>
        <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function SettingsView({
  hostname,
  version,
  theme,
  autoLaunch,
  checkingUpdate,
  quickAccessEnabled,
  onToggleTheme,
  onToggleAutoLaunch,
  onCheckUpdate,
  onRefreshPassword,
  onGoRemote,
  onToast,
}: Props) {
  const [section, setSection] = useState<SettingsSection>('general');
  const [prefs, setPrefs] = useState<AppPreferences>(DEFAULT_PREFS);
  const [whitelistDraft, setWhitelistDraft] = useState('');
  const [proxyDraft, setProxyDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.jubaodesk
      .getSettings()
      .then((res) => {
        if (res.preferences) {
          setPrefs(res.preferences);
          setWhitelistDraft(res.preferences.allowedIds || '');
          setProxyDraft(res.preferences.proxyAddress || '');
        }
      })
      .catch(() => {});
  }, []);

  const patchPref = async <K extends keyof AppPreferences>(key: K, value: AppPreferences[K], toastMsg: string) => {
    setSaving(true);
    const optimistic = { ...prefs, [key]: value };
    setPrefs(optimistic);
    try {
      const res = await window.jubaodesk.updateSettings({ [key]: value });
      if (res.ok && res.preferences) setPrefs(res.preferences);
      onToast(toastMsg);
    } catch {
      onToast('保存设置失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  const activeMeta = SECTIONS.find((s) => s.key === section) || SECTIONS[0];
  const ActiveIcon = activeMeta.icon;

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Settings Category Column */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/[0.06] dark:bg-[#0D1322]/70">
        <div className="px-2.5 pb-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
          偏好与设备设置
        </div>
        <nav className="space-y-1">
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/90 dark:bg-[#162544] dark:text-sky-300 dark:ring-sky-400/35'
                    : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-blue-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Right Settings Content Area */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl">
          {/* Section Header */}
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-200/80 dark:bg-[#162544] dark:text-sky-400 dark:ring-sky-400/30">
              <ActiveIcon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[18px] font-bold text-slate-900 dark:text-white">{activeMeta.label}</h2>
              <p className="text-[12px] text-slate-500 dark:text-slate-400">{activeMeta.desc}</p>
            </div>
          </div>

          {/* Section Body Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-2 shadow-[0_8px_24px_rgba(15,23,42,0.04)] dark:border-white/[0.08] dark:bg-[#11192B] dark:shadow-[0_14px_32px_rgba(0,0,0,0.3)]">
            {section === 'general' && (
              <>
                <SettingRow
                  title="当前设备名称"
                  description="供远程连接与云端设备列表识别的本机名称"
                  control={
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[12.5px] font-semibold text-slate-700 dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-200">
                      {hostname}
                    </span>
                  }
                />
                <SettingRow
                  title="随 Windows 自动启动"
                  description="开机后自动在后台就绪，确保无人值守时随时可被安全远程访问"
                  control={<Toggle checked={autoLaunch} onChange={onToggleAutoLaunch} />}
                />
                <SettingRow
                  title="关闭主窗口时最小化到系统托盘"
                  description="开启后点击右上角关闭按钮将保留后台运行；关闭后将直接退出程序"
                  control={
                    <Toggle
                      checked={prefs.closeToTray}
                      disabled={saving}
                      onChange={(v) => patchPref('closeToTray', v, v ? '关闭窗口时将最小化到托盘' : '关闭窗口时将直接退出程序')}
                    />
                  }
                />
                <SettingRow
                  title="界面外观皮肤"
                  description="在清爽明亮的白天主题与护眼低对比的黑夜主题之间切换"
                  control={
                    <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-white/10 dark:bg-[#090E1A]">
                      <button
                        type="button"
                        onClick={() => theme !== 'light' && onToggleTheme()}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                          theme === 'light'
                            ? 'bg-white text-blue-700 shadow-sm'
                            : 'text-slate-500 hover:text-slate-200'
                        }`}
                      >
                        <Sun className="h-3.5 w-3.5" />
                        白天
                      </button>
                      <button
                        type="button"
                        onClick={() => theme !== 'dark' && onToggleTheme()}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                          theme === 'dark'
                            ? 'bg-[#1A2947] text-sky-300 shadow-sm'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <Moon className="h-3.5 w-3.5" />
                        黑夜
                      </button>
                    </div>
                  }
                />
              </>
            )}

            {section === 'security' && (
              <>
                <SettingRow
                  title="传入连接访问控制"
                  description="控制其他设备连接本机时的默认操作权限与确认方式"
                  control={
                    <select
                      value={prefs.accessControl}
                      disabled={saving}
                      onChange={(e) => {
                        const v = e.target.value as AppPreferences['accessControl'];
                        const label = v === 'full' ? '完全访问权限' : v === 'view' ? '仅查看屏幕' : '需本机确认或密码';
                        patchPref('accessControl', v, `传入访问控制已设为：${label}`);
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    >
                      <option value="full">完全控制（键鼠 + 文件 + 剪贴板）</option>
                      <option value="confirm">连接前需本机确认或密码</option>
                      <option value="view">仅查看模式（禁止远程操控）</option>
                    </select>
                  }
                />
                <SettingRow
                  title="随机访问密码强度"
                  description="设置每次刷新随机密码时的位数，位数越长防暴力破解能力越强"
                  control={
                    <div className="flex items-center gap-2">
                      <select
                        value={prefs.randomPasswordLength}
                        disabled={saving}
                        onChange={(e) => {
                          const v = Number(e.target.value) as 6 | 8 | 10;
                          patchPref('randomPasswordLength', v, `随机密码长度已设为 ${v} 位`);
                        }}
                        className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                      >
                        <option value={6}>6 位标准</option>
                        <option value={8}>8 位安全（推荐）</option>
                        <option value={10}>10 位高强度</option>
                      </select>
                      <button
                        type="button"
                        onClick={onRefreshPassword}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-400/30 dark:bg-[#162544] dark:text-sky-300 dark:hover:bg-[#1E325B]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        立即刷新
                      </button>
                    </div>
                  }
                />
                <SettingRow
                  title="会话结束后自动刷新随机密码"
                  description="开启后，每次远程协助结束将自动生成全新随机密码，防止旧密码被重复使用"
                  control={
                    <Toggle
                      checked={prefs.refreshPwdAfterSession}
                      disabled={saving}
                      onChange={(v) =>
                        patchPref('refreshPwdAfterSession', v, v ? '已开启会话结束后自动刷新随机密码' : '已关闭会话后自动刷新密码')
                      }
                    />
                  }
                />
                <SettingRow
                  title="断开远程连接后自动锁定本机屏幕"
                  description="无人值守远程操作结束后自动锁定 Windows 桌面，防止现场旁人接管电脑"
                  control={
                    <Toggle
                      checked={prefs.lockAfterSessionEnd}
                      disabled={saving}
                      onChange={(v) =>
                        patchPref('lockAfterSessionEnd', v, v ? '已开启断开连接后自动锁屏' : '已关闭断开后自动锁屏')
                      }
                    />
                  }
                />
                <SettingRow
                  title="允许远程剪贴板同步"
                  description="关闭后可防止远程连接方读取或覆盖本机剪贴板中的敏感文本与代码"
                  control={
                    <Toggle
                      checked={prefs.allowClipboard}
                      disabled={saving || prefs.accessControl === 'view'}
                      onChange={(v) => patchPref('allowClipboard', v, v ? '已开启远程剪贴板同步' : '已禁止远程剪贴板同步')}
                    />
                  }
                />
                <SettingRow
                  title="允许远程文件传输"
                  description="关闭后其他设备将无法向本机上传或拉取本地文件，进一步降低泄密风险"
                  control={
                    <Toggle
                      checked={prefs.allowFileTransfer}
                      disabled={saving || prefs.accessControl === 'view'}
                      onChange={(v) => patchPref('allowFileTransfer', v, v ? '已允许远程文件传输' : '已禁止远程文件传输')}
                    />
                  }
                />
                <div className="border-b border-slate-100 py-4 dark:border-white/[0.06]">
                  <div className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">传入连接设备白名单（Allowlist）</div>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
                    留空表示不限制；填写后仅允许列表中的设备 ID 远程连接本机（多个 ID 用逗号或空格分隔）
                  </p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      value={whitelistDraft}
                      onChange={(e) => setWhitelistDraft(e.target.value)}
                      placeholder="例如：123456789, 987654321（留空则允许所有授权设备）"
                      className="h-9 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-[12px] text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        await patchPref(
                          'allowedIds',
                          whitelistDraft,
                          whitelistDraft.trim() ? '传入设备白名单已生效' : '已清空设备白名单限制'
                        );
                      }}
                      className="h-9 rounded-xl bg-blue-600 px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-500 dark:hover:bg-sky-400"
                    >
                      保存白名单
                    </button>
                  </div>
                </div>
                <SettingRow
                  title="无人值守固定访问密码"
                  description={
                    quickAccessEnabled
                      ? '已开启固定密码快捷访问，可在「远程支持」页面修改或关闭'
                      : '未开启固定密码，仅允许通过本机随机密码连接'
                  }
                  control={
                    <button
                      type="button"
                      onClick={onGoRemote}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[12px] font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-200 dark:hover:border-sky-400/40 dark:hover:bg-[#162544] dark:hover:text-sky-300"
                    >
                      前往配置
                    </button>
                  }
                />
              </>
            )}

            {section === 'remote' && (
              <>
                <SettingRow
                  title="画面缩放模式"
                  description="自适应铺满将自动等比缩放远程桌面以填满当前屏幕，彻底消除四周黑边"
                  control={
                    <select
                      value={prefs.viewStyle}
                      disabled={saving}
                      onChange={(e) => {
                        const v = e.target.value as AppPreferences['viewStyle'];
                        patchPref('viewStyle', v, v === 'adaptive' ? '已设为自适应铺满屏幕' : '已设为原始 1:1 比例');
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    >
                      <option value="adaptive">自适应铺满全屏（推荐）</option>
                      <option value="original">原始 1:1 像素比例</option>
                    </select>
                  }
                />
                <SettingRow
                  title="连接时自动进入真全屏"
                  description="建立远程控制后自动隐藏顶部系统标题栏，沉浸式全屏操控（按顶部悬浮条或快捷键可随时退出）"
                  control={
                    <Toggle
                      checked={prefs.startFullscreen}
                      disabled={saving}
                      onChange={(v) =>
                        patchPref('startFullscreen', v, v ? '已开启连接时自动真全屏' : '已切换为窗口最大化模式')
                      }
                    />
                  }
                />
                <SettingRow
                  title="远程画面显示质量"
                  description="根据当前网络带宽选择清晰度与帧率的平衡策略"
                  control={
                    <select
                      value={prefs.displayQuality}
                      disabled={saving}
                      onChange={(e) => {
                        const v = e.target.value as AppPreferences['displayQuality'];
                        const label = v === 'auto' ? '智能平衡' : v === 'best' ? '画质优先' : '流畅优先';
                        patchPref('displayQuality', v, `显示质量已切换为：${label}`);
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    >
                      <option value="auto">智能平衡（推荐）</option>
                      <option value="best">画质优先（高清无损）</option>
                      <option value="speed">流畅优先（低带宽极速）</option>
                    </select>
                  }
                />
                <SettingRow
                  title="远程画面帧率上限"
                  description="按使用场景选择最高帧率：常规办公推荐 60 FPS，设计/高刷屏可选 120 FPS"
                  control={
                    <select
                      value={prefs.fpsLimit}
                      disabled={saving}
                      onChange={(e) => {
                        const v = Number(e.target.value) as 30 | 60 | 120;
                        patchPref('fpsLimit', v, `画面帧率上限已设为 ${v} FPS`);
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    >
                      <option value={30}>30 FPS（省流量）</option>
                      <option value={60}>60 FPS（流畅推荐）</option>
                      <option value={120}>120 FPS（高刷极速）</option>
                    </select>
                  }
                />
                <SettingRow
                  title="视频编解码器偏好"
                  description="VP9 兼顾画质与兼容性；AV1 压缩率更高；H.264 适合老旧硬件设备"
                  control={
                    <select
                      value={prefs.codecPreference}
                      disabled={saving}
                      onChange={(e) => {
                        const v = e.target.value as AppPreferences['codecPreference'];
                        patchPref('codecPreference', v, `视频编解码器已切换为 ${v.toUpperCase()}`);
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    >
                      <option value="vp9">VP9（均衡推荐）</option>
                      <option value="av1">AV1（高清低码率）</option>
                      <option value="h264">H.264（通用兼容）</option>
                    </select>
                  }
                />
                <SettingRow
                  title="显示远程鼠标光标"
                  description="在控制端实时同步显示被控端鼠标指针位置"
                  control={
                    <Toggle
                      checked={prefs.showRemoteCursor}
                      disabled={saving}
                      onChange={(v) => patchPref('showRemoteCursor', v, v ? '已开启显示远程光标' : '已隐藏远程光标')}
                    />
                  }
                />
                <SettingRow
                  title="连接时隐藏远程桌面壁纸"
                  description="以纯色背景替代高分辨率壁纸，可显著降低弱网环境下的带宽占用"
                  control={
                    <Toggle
                      checked={prefs.removeRemoteWallpaper}
                      disabled={saving}
                      onChange={(v) => patchPref('removeRemoteWallpaper', v, v ? '已开启自动隐藏远程壁纸' : '已恢复显示远程壁纸')}
                    />
                  }
                />
                <SettingRow
                  title="启用硬件加速编解码"
                  description="默认关闭以彻底规避部分 Windows 显卡驱动下右键菜单画面残留问题；仅在确认显卡兼容时开启"
                  control={
                    <Toggle
                      checked={prefs.hardwareCodec}
                      disabled={saving}
                      onChange={(v) => patchPref('hardwareCodec', v, v ? '已开启硬件编解码（新会话生效）' : '已切换为稳定软件编解码')}
                    />
                  }
                />
              </>
            )}

            {section === 'network' && (
              <>
                <SettingRow
                  title="允许局域网 IP 直连"
                  description="同一局域网内设备可直接通过内网 IP 建立毫秒级点对点连接，无需绕行公网"
                  control={
                    <Toggle
                      checked={prefs.directLanAccess}
                      disabled={saving}
                      onChange={(v) => patchPref('directLanAccess', v, v ? '已允许局域网直连' : '已关闭局域网直连')}
                    />
                  }
                />
                <SettingRow
                  title="传输远程计算机声音"
                  description="远程控制时实时同步播放对方电脑的系统音频与提示音"
                  control={
                    <Toggle
                      checked={prefs.enableAudio}
                      disabled={saving}
                      onChange={(v) => patchPref('enableAudio', v, v ? '已开启远程音频传输' : '已关闭远程音频传输')}
                    />
                  }
                />
                <SettingRow
                  title="网络代理模式"
                  description="企业内网需通过代理出网时可配置 SOCKS5 代理服务器"
                  control={
                    <select
                      value={prefs.proxyMode}
                      disabled={saving}
                      onChange={(e) => {
                        const v = e.target.value as AppPreferences['proxyMode'];
                        const label = v === 'none' ? '直接连接' : v === 'system' ? '跟随系统代理' : '自定义 SOCKS5';
                        patchPref('proxyMode', v, `网络代理模式已切换为：${label}`);
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[12.5px] font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                    >
                      <option value="none">直接连接（默认）</option>
                      <option value="system">跟随系统代理</option>
                      <option value="socks5">自定义 SOCKS5 代理</option>
                    </select>
                  }
                />
                {prefs.proxyMode === 'socks5' && (
                  <div className="border-b border-slate-100 py-4 last:border-b-0 dark:border-white/[0.06]">
                    <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">SOCKS5 代理地址</div>
                    <p className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">格式：host:port（例如 127.0.0.1:1080）</p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        value={proxyDraft}
                        onChange={(e) => setProxyDraft(e.target.value)}
                        placeholder="127.0.0.1:1080"
                        className="h-9 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-[12px] text-slate-800 focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => patchPref('proxyAddress', proxyDraft.trim(), 'SOCKS5 代理地址已保存')}
                        className="h-9 rounded-xl bg-blue-600 px-3.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-500 dark:hover:bg-sky-400"
                      >
                        保存代理
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {section === 'about' && (
              <>
                <SettingRow
                  title="匿名崩溃与性能诊断"
                  description="仅在程序发生异常时上报脱敏后的错误堆栈，不包含任何密码或个人数据"
                  control={
                    <Toggle
                      checked={prefs.telemetryOptIn}
                      disabled={saving}
                      onChange={(v) => patchPref('telemetryOptIn', v, v ? '已开启匿名稳定性诊断' : '已关闭匿名稳定性诊断')}
                    />
                  }
                />
                <SettingRow
                  title={`JubaoDesk Windows 客户端 v${version}`}
                  description="全用户永久免费 · 无商业限速 · 开源透明"
                  control={
                    <button
                      type="button"
                      disabled={checkingUpdate}
                      onClick={onCheckUpdate}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-500 dark:hover:bg-sky-400"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {checkingUpdate ? '正在检查...' : '检查更新'}
                    </button>
                  }
                />
                <SettingRow
                  title="官方交流社区与开源仓库"
                  description="反馈问题、交流使用技巧或获取多平台最新版本"
                  control={
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => window.jubaodesk.openExternal('https://t.me/jubaodesk')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[12px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-400/30 dark:bg-[#162544] dark:text-sky-300 dark:hover:bg-[#1E325B]"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Telegram 群
                      </button>
                      <button
                        type="button"
                        onClick={() => window.jubaodesk.openExternal('https://github.com/mileslingfeng-source/jubaodesk')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#090E1A] dark:text-slate-200 dark:hover:bg-white/[0.06]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        GitHub
                      </button>
                    </div>
                  }
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
