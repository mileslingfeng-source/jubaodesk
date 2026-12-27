import { app, BrowserWindow, ipcMain, clipboard, Tray, Menu, nativeImage, shell, powerMonitor, screen } from 'electron';
import { execFile } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {
  ensureSilentTransportConfig,
  getDeviceId,
  loadStore,
  saveStore,
  getPreferences,
  updatePreferences,
  type AppPreferences,
  generateRandomPassword,
  hashDevicePassword,
  applyEnginePassword,
  checkConnectionReady,
  launchRemoteSession,
  backendFetch,
  getBackendApiUrl,
} from './engine';
import { desktopTelemetry } from './telemetry';
import { MobileRemoteHost } from './mobile-host';

let mainWindow: BrowserWindow | null = null;
let hudWindow: BrowserWindow | null = null;
let phoneViewerWindow: BrowserWindow | null = null;
let webrtcWindow: BrowserWindow | null = null;
let webrtcReady = false;
let pendingWebRtcCmds: Array<Record<string, unknown>> = [];
let tray: Tray | null = null;
let isQuitting = false;
let mobileHost: MobileRemoteHost | null = null;
let mobileSessionActive = false;
type PersistedUser = { id: number; username: string; email: string; role: string; avatarColor: string };
type ActiveHudSession = {
  remoteId: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  startedAt: number;
  pid?: number;
};
type ActivePhoneSession = {
  remoteId: string;
  alias: string;
  targetType: 'android' | 'ios';
  mode: 'desktop' | 'file' | 'view';
  sessionTicket: string;
  passwordHash: string;
  apiBase: string;
};
let activeHudSession: ActiveHudSession | null = null;
let activePhoneSession: ActivePhoneSession | null = null;
const HUD_EXPANDED_W = 286;
const HUD_COLLAPSED_W = 34;
const HUD_HEIGHT = 60;
const HUD_BOTTOM_MARGIN = 22;

function positionHudWindow(collapsed: boolean): void {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const w = collapsed ? HUD_COLLAPSED_W : HUD_EXPANDED_W;
  const x = wa.x + wa.width - w;
  const y = wa.y + wa.height - HUD_HEIGHT - HUD_BOTTOM_MARGIN;
  hudWindow.setBounds({ x, y, width: w, height: HUD_HEIGHT }, false);
}

function sendToWebRtcHost(payload: Record<string, unknown>): void {
  if (!webrtcWindow || webrtcWindow.isDestroyed()) return;
  if (!webrtcReady) {
    pendingWebRtcCmds.push(payload);
    return;
  }
  try {
    webrtcWindow.webContents.send('webrtc:cmd', payload);
  } catch {
    // ignore
  }
}

function stopWebRtcHostWindow(): void {
  pendingWebRtcCmds = [];
  if (webrtcWindow && !webrtcWindow.isDestroyed()) {
    try {
      webrtcWindow.webContents.send('webrtc:cmd', { cmd: 'stop' });
    } catch {
      // ignore
    }
    try {
      webrtcWindow.destroy();
    } catch {
      // ignore
    }
  }
  webrtcWindow = null;
  webrtcReady = false;
}

function startWebRtcHostWindow(cfg: {
  sourceId: string;
  quality: 'auto' | 'best' | 'speed';
  iceServers: unknown[];
  maxWidth: number;
  maxHeight: number;
}): void {
  stopWebRtcHostWindow();
  webrtcReady = false;
  pendingWebRtcCmds = [{ cmd: 'start', ...cfg }];
  webrtcWindow = new BrowserWindow({
    width: 320,
    height: 180,
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'webrtc-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      devTools: false,
    },
  });
  webrtcWindow.webContents.once('did-finish-load', () => {
    webrtcReady = true;
    const queued = pendingWebRtcCmds.splice(0, pendingWebRtcCmds.length);
    for (const cmd of queued) {
      sendToWebRtcHost(cmd);
    }
  });
  webrtcWindow.on('closed', () => {
    webrtcWindow = null;
    webrtcReady = false;
    pendingWebRtcCmds = [];
  });
  webrtcWindow.loadFile(path.join(__dirname, 'webrtc-host.html')).catch(() => {
    mobileHost?.notifyWebRtcState('failed');
  });
}

function closeSessionHud(): void {
  activeHudSession = null;
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.close();
  }
  hudWindow = null;
}

function getSafePhoneViewerState() {
  if (!activePhoneSession) return null;
  return {
    remoteId: activePhoneSession.remoteId,
    alias: activePhoneSession.alias,
    targetType: activePhoneSession.targetType,
    mode: activePhoneSession.mode,
    sessionTicket: activePhoneSession.sessionTicket,
    apiBase: activePhoneSession.apiBase,
  };
}

function closePhoneViewerWindow(): void {
  activePhoneSession = null;
  if (phoneViewerWindow && !phoneViewerWindow.isDestroyed()) {
    try {
      phoneViewerWindow.close();
    } catch {
      // ignore
    }
  }
  phoneViewerWindow = null;
}

function openPhoneViewerWindow(session: ActivePhoneSession): void {
  activePhoneSession = session;
  const safePayload = getSafePhoneViewerState();
  const winTitle = `JubaoDesk · ${session.alias} (${session.targetType === 'ios' ? 'iOS' : 'Android'})`;
  if (phoneViewerWindow && !phoneViewerWindow.isDestroyed()) {
    phoneViewerWindow.setTitle(winTitle);
    if (safePayload) {
      phoneViewerWindow.webContents.send('phone-viewer:state', safePayload);
    }
    if (phoneViewerWindow.isMinimized()) phoneViewerWindow.restore();
    phoneViewerWindow.show();
    phoneViewerWindow.focus();
    return;
  }

  const iconPath = resolveAppIconPath();
  const winIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  phoneViewerWindow = new BrowserWindow({
    width: 500,
    height: 840,
    minWidth: 380,
    minHeight: 560,
    title: winTitle,
    icon: winIcon,
    autoHideMenuBar: true,
    backgroundColor: '#020617',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      devTools: Boolean(process.env.VITE_DEV_SERVER_URL),
    },
  });

  phoneViewerWindow.setMenuBarVisibility(false);
  try {
    phoneViewerWindow.removeMenu();
  } catch {
    // ignore
  }

  if (!process.env.VITE_DEV_SERVER_URL) {
    phoneViewerWindow.webContents.on('before-input-event', (event, input) => {
      const key = (input.key || '').toLowerCase();
      if (
        key === 'f12' ||
        ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'))
      ) {
        event.preventDefault();
      }
    });
    phoneViewerWindow.webContents.on('devtools-opened', () => {
      phoneViewerWindow?.webContents.closeDevTools();
    });
  }

  phoneViewerWindow.once('ready-to-show', () => {
    phoneViewerWindow?.show();
    phoneViewerWindow?.focus();
    const cur = getSafePhoneViewerState();
    if (cur) phoneViewerWindow?.webContents.send('phone-viewer:state', cur);
  });
  phoneViewerWindow.on('closed', () => {
    phoneViewerWindow = null;
    activePhoneSession = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    const sep = devUrl.includes('?') ? '&' : '?';
    phoneViewerWindow.loadURL(`${devUrl}${sep}view=phone-viewer`);
  } else {
    phoneViewerWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: { view: 'phone-viewer' },
    });
  }
}

function openSessionHud(session: ActiveHudSession): void {
  activeHudSession = session;
  const payload = {
    remoteId: session.remoteId,
    alias: session.alias,
    mode: session.mode,
    startedAt: session.startedAt,
  };
  if (hudWindow && !hudWindow.isDestroyed()) {
    positionHudWindow(false);
    hudWindow.webContents.send('hud:state', payload);
    hudWindow.showInactive();
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  hudWindow = new BrowserWindow({
    width: HUD_EXPANDED_W,
    height: HUD_HEIGHT,
    x: wa.x + wa.width - HUD_EXPANDED_W,
    y: wa.y + wa.height - HUD_HEIGHT - HUD_BOTTOM_MARGIN,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      devTools: Boolean(process.env.VITE_DEV_SERVER_URL),
    },
  });

  if (!process.env.VITE_DEV_SERVER_URL) {
    hudWindow.webContents.on('before-input-event', (event, input) => {
      const key = (input.key || '').toLowerCase();
      if (
        key === 'f12' ||
        ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'))
      ) {
        event.preventDefault();
      }
    });
    hudWindow.webContents.on('devtools-opened', () => {
      hudWindow?.webContents.closeDevTools();
    });
  }
  hudWindow.setAlwaysOnTop(true, 'screen-saver');
  hudWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  hudWindow.once('ready-to-show', () => {
    positionHudWindow(false);
    hudWindow?.showInactive();
    hudWindow?.webContents.send('hud:state', payload);
  });
  hudWindow.on('closed', () => {
    hudWindow = null;
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) hudWindow.loadURL(`${devUrl}#session-hud`);
  else hudWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'session-hud' });
}

// Set explicit Windows AppUserModelId so Taskbar pins & notifications bind to JubaoDesk brand icon
if (process.platform === 'win32') {
  app.setAppUserModelId('com.jubaodesk.desktop');
}

// Enforce single desktop instance (TeamViewer / ToDesk standard — prevent duplicate tray & config race)
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

function resolveAppIconPath(): string {
  const candidates = [
    path.resolve(process.resourcesPath || '', '../jubaodesk.ico'),
    path.resolve(__dirname, '../../assets/jubaodesk.ico'),
    path.resolve(process.execPath, '../jubaodesk.ico'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return candidates[1];
}

function showMainWindow(): void {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

let rebuildTrayMenuFn: (() => Promise<void>) | null = null;

function setupTray(): void {
  if (tray) return;
  const iconPath = resolveAppIconPath();
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('JubaoDesk 远程控制 (运行中)');
  tray.on('double-click', () => showMainWindow());
  tray.on('click', () => showMainWindow());

  const rebuildMenu = async () => {
    const id = await getDeviceId().catch(() => '');
    const autoLaunch = app.getLoginItemSettings().openAtLogin;
    const recent = (loadStore().history || []).slice(0, 5);
    const recentItems =
      recent.length > 0
        ? recent.map((h) => ({
            label: `${h.alias || h.id} (${h.id})`,
            click: async () => {
              const res = await connectRemoteSession({
                id: h.id,
                mode: h.mode || 'desktop',
                alias: h.alias,
              });
              if (!res.ok) {
                showMainWindow();
                mainWindow?.webContents.send('app:toast', res.error || '请先输入访问密码后再连接');
              }
            },
          }))
        : [{ label: '暂无最近连接记录', enabled: false }];

    const menu = Menu.buildFromTemplate([
      { label: '打开 JubaoDesk 主界面', click: () => showMainWindow() },
      {
        label: id ? `复制本机 ID (${id})` : '复制本机 ID',
        enabled: Boolean(id),
        click: () => {
          if (id) clipboard.writeText(id);
        },
      },
      { label: '最近连接', submenu: recentItems },
      { type: 'separator' },
      {
        label: '开机自动启动',
        type: 'checkbox',
        checked: autoLaunch,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          rebuildMenu();
        },
      },
      { type: 'separator' },
      {
        label: '完全退出 JubaoDesk',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray?.setContextMenu(menu);
  };
  rebuildTrayMenuFn = rebuildMenu;
  rebuildMenu();
}

function isAuthExpired(res: { status: number; data?: unknown }): boolean {
  if (res.status === 401) return true;
  if (res.status === 403) {
    const code = (res.data as { code?: string } | undefined)?.code;
    return code === 'ACCOUNT_DISABLED';
  }
  return false;
}

function clearStaleAuth(): void {
  const store = loadStore();
  if (store.authToken || store.authUser) {
    delete store.authToken;
    delete store.authUser;
    saveStore(store);
  }
}

async function rotateRandomPasswordIfNeeded(): Promise<void> {
  try {
    const curStore = loadStore();
    const prefs = getPreferences(curStore);
    if (prefs.refreshPwdAfterSession && (!curStore.quickAccessEnabled || !curStore.fixedPassword)) {
      const nextPwd = generateRandomPassword(prefs.randomPasswordLength);
      const sync = await applyEnginePassword(nextPwd);
      if (sync.ok) {
        curStore.tempPassword = nextPwd;
        saveStore(curStore);
        sendDeviceHeartbeat().catch(() => {});
        mainWindow?.webContents.send('engine:password-rotated', nextPwd);
      }
    }
  } catch {
    // non-fatal
  }
}

async function connectRemoteSession(payload: {
  id: string;
  mode: 'desktop' | 'file' | 'view';
  password?: string;
  alias?: string;
}): Promise<{ ok: boolean; needPassword?: boolean; error?: string; pid?: number; history: ReturnType<typeof loadStore>['history'] }> {
  const localId = await getDeviceId();
  const cleanId = payload.id.replace(/\D/g, '');
  if (cleanId.length < 6) {
    return { ok: false, error: '请输入有效的对方设备 ID', history: loadStore().history };
  }
  if (localId && cleanId === localId) {
    return {
      ok: false,
      error: '不能远程控制本机自己（请在其他电脑登录同一账号或使用其他设备连接此主机）',
      history: loadStore().history,
    };
  }
  let pwd = String(payload.password || '').trim();
  if (!pwd) {
    pwd = await resolveSavedQuickPassword(cleanId);
  }
  if (!pwd) {
    return { ok: false, needPassword: true, error: '该设备未配置快捷密码，请输入访问密码', history: loadStore().history };
  }

  // Pre-connect password verification: validate BEFORE opening any remote control window
  const pwdHash = hashDevicePassword(cleanId, pwd);
  let targetType: 'windows' | 'android' | 'ios' = 'windows';
  let hostOnline: boolean | undefined;
  let sessionTicket = '';
  try {
    const check = await backendFetch<{
      ok?: boolean;
      verified?: boolean | null;
      message?: string;
      targetType?: string;
      hostOnline?: boolean;
      sessionTicket?: string;
    }>('/api/v1/devices/verify-password', {
      method: 'POST',
      body: { remoteId: cleanId, passwordHash: pwdHash, mode: payload.mode },
    });
    if (check.status === 429 || check.data?.verified === false) {
      return {
        ok: false,
        error: check.data?.message || (check.status === 429 ? '密码尝试过于频繁，请稍后再试' : '访问密码错误，请核对对方密码后重试'),
        history: loadStore().history,
      };
    }
    if (check.data?.targetType === 'android' || check.data?.targetType === 'ios') {
      targetType = check.data.targetType;
    }
    hostOnline = check.data?.hostOnline;
    sessionTicket = String(check.data?.sessionTicket || '');
  } catch {
    // non-fatal network fallback for PC-to-PC
  }

  // Mobile target branch: open built-in PhoneRemoteViewer window (never launch native PC engine)
  if (targetType === 'android' || targetType === 'ios') {
    if (hostOnline === false) {
      return {
        ok: false,
        error: '目标手机当前未开启被控或已离线，请在手机端打开「允许被控」后重试',
        history: loadStore().history,
      };
    }
    if (!sessionTicket) {
      return {
        ok: false,
        error: '无法建立加密连接通道，请稍后重试',
        history: loadStore().history,
      };
    }
    const alias = String(payload.alias || '').trim() || `设备 ${cleanId.slice(-4)}`;
    const store = loadStore();
    store.history = [
      { id: cleanId, alias, mode: payload.mode, lastConnectedAt: new Date().toISOString() },
      ...store.history.filter((item) => item.id !== cleanId),
    ].slice(0, 12);
    saveStore(store);

    if (store.authToken) {
      backendFetch('/api/v1/sessions', {
        method: 'POST',
        token: store.authToken,
        body: { sourceDeviceId: localId, targetDeviceId: cleanId, targetName: alias, mode: payload.mode },
      }).catch(() => {});
    }

    openPhoneViewerWindow({
      remoteId: cleanId,
      alias,
      targetType,
      mode: payload.mode,
      sessionTicket,
      passwordHash: pwdHash,
      apiBase: getBackendApiUrl(),
    });
    if (rebuildTrayMenuFn) rebuildTrayMenuFn().catch(() => {});
    return { ok: true, history: loadStore().history };
  }

  // Outgoing controller side NEVER opens the floating HUD (HUD is controlled-side only)
  const res = launchRemoteSession(payload.id, payload.mode, pwd, payload.alias, localId);
  if (res.ok && rebuildTrayMenuFn) rebuildTrayMenuFn().catch(() => {});
  return { ...res, history: loadStore().history };
}

async function syncSelfDeviceToCloud(token: string, syncQuickPassword = false): Promise<void> {
  if (!token) return;
  try {
    const deviceId = await getDeviceId();
    if (!deviceId) return;
    const store = loadStore();
    await backendFetch('/api/v1/devices/sync-self', {
      method: 'POST',
      token,
      body: {
        remoteId: deviceId,
        hostname: os.hostname(),
        osName: `${os.type()} ${os.release()}`,
        syncQuickPassword,
        quickPassword: store.quickAccessEnabled ? store.fixedPassword : '',
      },
    });
  } catch {
    // non-fatal background sync
  }
}

async function mergeLocalDevicesToCloud(token: string): Promise<void> {
  if (!token) return;
  try {
    const store = loadStore();
    const localId = await getDeviceId().catch(() => '');
    const candidates = (store.localDevices || []).filter((d) => d.remoteId && d.remoteId !== localId);
    if (candidates.length === 0) return;
    const res = await backendFetch<{ ok?: boolean }>('/api/v1/devices/merge-local', {
      method: 'POST',
      token,
      body: { devices: candidates },
    });
    if (res.ok) {
      // Keep localDevices intact if offline; cloud is now authoritative when logged in
      store.localDevices = [];
      saveStore(store);
    }
  } catch {
    // non-fatal; retry on next login
  }
}

function createWindow() {
  const iconPath = resolveAppIconPath();
  const winIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  mainWindow = new BrowserWindow({
    width: 1160,
    height: 750,
    minWidth: 980,
    minHeight: 650,
    frame: false,
    backgroundColor: '#F3F6FB',
    show: false,
    title: 'JubaoDesk 远程控制',
    icon: winIcon || iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      devTools: Boolean(process.env.VITE_DEV_SERVER_URL),
    },
  });

  if (!process.env.VITE_DEV_SERVER_URL) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = (input.key || '').toLowerCase();
      if (
        key === 'f12' ||
        ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'))
      ) {
        event.preventDefault();
      }
    });
    mainWindow.webContents.on('devtools-opened', () => {
      mainWindow?.webContents.closeDevTools();
    });
  }

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('close', (e) => {
    const prefs = getPreferences();
    if (!isQuitting && tray && prefs.closeToTray) {
      e.preventDefault();
      mainWindow?.hide();
    } else {
      isQuitting = true;
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
}

let heartbeatTimer: NodeJS.Timeout | null = null;
let incomingPollTimer: NodeJS.Timeout | null = null;
let incomingPollBusy = false;

async function sendDeviceHeartbeat(): Promise<void> {
  try {
    const deviceId = await getDeviceId();
    if (!deviceId) return;
    const store = loadStore();
    const activePwd = store.quickAccessEnabled && store.fixedPassword ? store.fixedPassword : store.tempPassword;
    const passwordHash = activePwd ? hashDevicePassword(deviceId, activePwd) : '';
    await backendFetch('/api/v1/devices/heartbeat', {
      method: 'POST',
      token: store.authToken,
      body: {
        remoteId: deviceId,
        hostname: os.hostname(),
        osName: `${os.type()} ${os.release()}`,
        version: app.getVersion() || '1.9.0',
        passwordHash,
        hostSecret: store.hostSecret || '',
      },
    });
  } catch {
    // non-fatal background heartbeat
  }
}

async function resolveSavedQuickPassword(cleanId: string): Promise<string> {
  const store = loadStore();
  const localHit = (store.localDevices || []).find(
    (d) => d.remoteId.replace(/\D/g, '') === cleanId && d.quickPassword && d.quickPassword.trim()
  );
  if (localHit?.quickPassword) return localHit.quickPassword.trim();
  if (store.authToken) {
    try {
      const qs = new URLSearchParams({ q: cleanId, page: '1', pageSize: '10' });
      const res = await backendFetch<{
        devices?: Array<{ remoteId?: string; quickPassword?: string; hasQuickAccess?: boolean }>;
      }>(`/api/v1/devices?${qs.toString()}`, { token: store.authToken });
      if (res.ok && Array.isArray(res.data.devices)) {
        const match = res.data.devices.find(
          (d) => String(d.remoteId || '').replace(/\D/g, '') === cleanId && d.quickPassword && d.quickPassword.trim()
        );
        if (match?.quickPassword) return match.quickPassword.trim();
      }
    } catch {
      // non-fatal
    }
  }
  return '';
}

function pollIncomingRemoteSession(): void {
  if (process.platform !== 'win32' || incomingPollBusy) return;
  incomingPollBusy = true;
  const csharp =
    'public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam); ' +
    '[DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam); ' +
    '[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid); ' +
    '[DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int cmd); ' +
    '[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd); ' +
    'public static int HideByPids(uint[] pids) { ' +
    '  int hidden = 0; ' +
    '  EnumWindows((h, l) => { ' +
    '    uint p; GetWindowThreadProcessId(h, out p); ' +
    '    if (Array.IndexOf(pids, p) >= 0 && IsWindowVisible(h)) { ShowWindow(h, 0); hidden++; } ' +
    '    return true; ' +
    '  }, IntPtr.Zero); ' +
    '  return hidden; ' +
    '}';
  const ps = [
    `$ProgressPreference = 'SilentlyContinue'`,
    `$procs = Get-CimInstance Win32_Process -Filter "Name='rustdesk.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match '--cm' }`,
    `if ($procs) {`,
    `  $pids = [uint32[]]@($procs | ForEach-Object { [uint32]$_.ProcessId })`,
    `  try {`,
    `    $sig = '${csharp}'`,
    `    if (-not ('Win32.JbCmHide2' -as [type])) { Add-Type -MemberDefinition $sig -Name 'JbCmHide2' -Namespace 'Win32' | Out-Null }`,
    `    [void][Win32.JbCmHide2]::HideByPids($pids)`,
    `  } catch {}`,
    `  Write-Output ("CMPID=" + $pids[0])`,
    `}`,
  ].join('\n');
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');

  execFile(
    'powershell.exe',
    ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
    { timeout: 3500, windowsHide: true },
    async (err, stdout) => {
      incomingPollBusy = false;
      if (err) return;
      const m = String(stdout || '').match(/CMPID=(\d+)/);
      const cmPid = m ? Number(m[1]) : 0;
      if (cmPid > 0) {
        if (!activeHudSession || activeHudSession.pid !== cmPid) {
          const myId = await getDeviceId().catch(() => '');
          openSessionHud({
            remoteId: myId,
            alias: '正在被远程控制',
            mode: 'desktop',
            startedAt: Date.now(),
            pid: cmPid,
          });
        }
      } else if (activeHudSession && !mobileSessionActive) {
        closeSessionHud();
        rotateRandomPasswordIfNeeded().catch(() => {});
      }
    }
  );
}

app.whenReady().then(async () => {
  const initPrefs = getPreferences();
  desktopTelemetry.init(app.getVersion() || '1.9.0', initPrefs.telemetryOptIn);
  desktopTelemetry.addBreadcrumb('lifecycle', 'app.ready');
  ensureSilentTransportConfig();
  const store = loadStore();
  const activePwd = store.quickAccessEnabled && store.fixedPassword ? store.fixedPassword : store.tempPassword;
  await applyEnginePassword(activePwd);

  createWindow();
  setupTray();
  await sendDeviceHeartbeat();
  heartbeatTimer = setInterval(sendDeviceHeartbeat, 30000);
  // Floating HUD ONLY appears on the controlled side when an incoming session is active
  incomingPollTimer = setInterval(pollIncomingRemoteSession, 1200);

  ipcMain.on('webrtc:signal', (_event, payload: Record<string, unknown>) => {
    if (payload && typeof payload === 'object') {
      mobileHost?.sendWebRtcSignal(payload);
    }
  });
  ipcMain.on('webrtc:state', (_event, payload: { state?: string }) => {
    if (payload?.state) {
      mobileHost?.notifyWebRtcState(payload.state);
    }
  });
  ipcMain.on('webrtc:input', (_event, msg: Record<string, unknown>) => {
    if (msg && typeof msg === 'object') {
      mobileHost?.handleRemoteInput(msg);
    }
  });

  // Mobile-to-PC live screen & input remote host (WebRTC H.264 primary + Frame-ACK JPEG fallback)
  mobileHost = new MobileRemoteHost({
    getDeviceId,
    getHostSecret: () => loadStore().hostSecret || '',
    getBackendApi: getBackendApiUrl,
    getAppVersion: () => app.getVersion() || '1.9.0',
    onSessionStart: ({ clientName, mode }) => {
      mobileSessionActive = true;
      openSessionHud({
        remoteId: 'MOBILE',
        alias: clientName || '手机端正在控制',
        mode,
        startedAt: Date.now(),
      });
    },
    onSessionEnd: () => {
      mobileSessionActive = false;
      stopWebRtcHostWindow();
      closeSessionHud();
      rotateRandomPasswordIfNeeded().catch(() => {});
    },
    onWebRtcStart: (cfg) => {
      startWebRtcHostWindow(cfg);
    },
    onWebRtcSignal: (msg) => {
      sendToWebRtcHost({ cmd: 'signal', msg });
    },
    onWebRtcQuality: (quality) => {
      sendToWebRtcHost({ cmd: 'quality', quality });
    },
    onWebRtcStop: () => {
      stopWebRtcHostWindow();
    },
  });
  mobileHost.start();

  // Instant reconnect & heartbeat after Windows sleep/hibernation or screen unlock
  const onPowerWake = () => {
    sendDeviceHeartbeat();
    mobileHost?.reconnectNow();
    const s = loadStore();
    if (s.authToken) syncSelfDeviceToCloud(s.authToken, false).catch(() => {});
  };
  powerMonitor.on('resume', onPowerWake);
  powerMonitor.on('unlock-screen', onPowerWake);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (mobileHost) {
    mobileHost.stop();
    mobileHost = null;
  }
  if (incomingPollTimer) {
    clearInterval(incomingPollTimer);
    incomingPollTimer = null;
  }
  stopWebRtcHostWindow();
  closePhoneViewerWindow();
  closeSessionHud();
  desktopTelemetry.flush(true).catch(() => {});
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
    if (process.platform !== 'darwin') app.quit();
  }
});

ipcMain.handle('win:minimize', () => mainWindow?.minimize());
ipcMain.handle('win:maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});
ipcMain.handle('win:close', () => {
  const prefs = getPreferences();
  if (tray && prefs.closeToTray) {
    mainWindow?.hide();
  } else {
    isQuitting = true;
    app.quit();
  }
});
ipcMain.handle('app:quit', () => {
  desktopTelemetry.flush(true).catch(() => {});
  isQuitting = true;
  app.quit();
});
ipcMain.handle('telemetry:capture', (_e, payload: Record<string, unknown>) => {
  desktopTelemetry.captureEvent(payload);
  return true;
});
ipcMain.handle('telemetry:breadcrumb', (_e, category: string, message: string) => {
  desktopTelemetry.addBreadcrumb(category, message);
  return true;
});
ipcMain.handle('app:get-settings', () => {
  const preferences = getPreferences();
  return {
    autoLaunch: app.getLoginItemSettings().openAtLogin,
    version: app.getVersion() || '1.9.0',
    minimizeToTray: Boolean(tray && preferences.closeToTray),
    preferences,
  };
});
ipcMain.handle('app:update-settings', (_e, patch: Partial<AppPreferences>) => {
  const preferences = updatePreferences(patch || {});
  if (patch && 'telemetryOptIn' in patch) {
    desktopTelemetry.setEnabled(preferences.telemetryOptIn);
  }
  return { ok: true, preferences };
});
ipcMain.handle('app:set-auto-launch', (_e, enabled: boolean) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  return { ok: true, autoLaunch: app.getLoginItemSettings().openAtLogin };
});
ipcMain.handle('app:check-update', async () => {
  const currentVersion = app.getVersion() || '1.9.0';
  const res = await backendFetch<{
    ok?: boolean;
    latestVersion?: string;
    downloadUrl?: string;
    releaseNotes?: string[];
  }>('/api/v1/version');
  if (!res.ok || !res.data.latestVersion) {
    return { ok: false, currentVersion, hasUpdate: false, message: '检查更新失败，请稍后重试' };
  }
  const latest = res.data.latestVersion;
  const toNum = (v: string) => v.split('.').map((n) => Number(n) || 0);
  const a = toNum(currentVersion);
  const b = toNum(latest);
  const hasUpdate = b[0] > a[0] || (b[0] === a[0] && (b[1] > a[1] || (b[1] === a[1] && b[2] > a[2])));
  return {
    ok: true,
    currentVersion,
    latestVersion: latest,
    hasUpdate,
    downloadUrl: res.data.downloadUrl || 'https://github.com/mileslingfeng-source/jubaodesk/releases/latest',
    releaseNotes: res.data.releaseNotes || [],
    message: hasUpdate ? `发现新版本 v${latest}` : `当前 v${currentVersion} 已是最新版本`,
  };
});
ipcMain.handle('app:open-external', async (_e, url: string) => {
  if (/^https?:\/\//i.test(url)) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});
ipcMain.handle('app:copy', (_e, text: string) => {
  clipboard.writeText(text);
  return true;
});

ipcMain.handle('app:bootstrap', async () => {
  const [deviceId, ready] = await Promise.all([getDeviceId(), checkConnectionReady()]);
  const store = loadStore();

  // Strictly validate persisted authToken against live backend to eliminate ghost-login state
  let authUser = store.authUser || null;
  let sessionExpired = false;
  if (store.authToken) {
    const check = await backendFetch<{ user?: PersistedUser; code?: string }>('/api/v1/auth/me?page=1&pageSize=1', {
      token: store.authToken,
    });
    if (isAuthExpired(check)) {
      clearStaleAuth();
      authUser = null;
      sessionExpired = true;
    } else if (check.ok && check.data.user) {
      store.authUser = check.data.user;
      saveStore(store);
      authUser = check.data.user;
      // Background lossless sync of current machine & any offline local devices
      mergeLocalDevicesToCloud(store.authToken)
        .then(() => syncSelfDeviceToCloud(store.authToken!, false))
        .catch(() => {});
    }
  } else if (store.authUser) {
    clearStaleAuth();
    authUser = null;
  }

  return {
    deviceId,
    hostname: os.hostname(),
    ready,
    tempPassword: store.tempPassword,
    quickAccessEnabled: store.quickAccessEnabled,
    fixedPassword: store.fixedPassword,
    history: store.history,
    authUser,
    sessionExpired,
  };
});

ipcMain.handle('app:ready-check', async () => ({ ready: await checkConnectionReady() }));

ipcMain.handle('engine:refresh-password', async () => {
  const store = loadStore();
  const prefs = getPreferences(store);
  const nextPwd = generateRandomPassword(prefs.randomPasswordLength);
  if (!store.quickAccessEnabled || !store.fixedPassword) {
    const sync = await applyEnginePassword(nextPwd);
    if (!sync.ok) {
      return { ok: false, tempPassword: store.tempPassword, error: sync.error || '刷新随机密码失败，请稍后重试' };
    }
    store.tempPassword = nextPwd;
    saveStore(store);
    sendDeviceHeartbeat().catch(() => {});
  } else {
    store.tempPassword = nextPwd;
    saveStore(store);
  }
  return { ok: true, tempPassword: store.tempPassword };
});

ipcMain.handle('engine:set-quick-access', async (_e, enabled: boolean, fixedPassword: string) => {
  const store = loadStore();
  if (enabled && fixedPassword.trim().length < 6) {
    return { ok: false, message: '开启快捷访问需要设置至少 6 位固定密码' };
  }
  const targetPwd = enabled ? fixedPassword.trim() : store.tempPassword;
  const sync = await applyEnginePassword(targetPwd);
  if (!sync.ok) {
    return { ok: false, message: `密码未能写入系统远控引擎：${sync.error || '请以管理员身份运行'}` };
  }
  store.quickAccessEnabled = enabled;
  store.fixedPassword = fixedPassword.trim();
  saveStore(store);
  sendDeviceHeartbeat().catch(() => {});
  if (store.authToken) {
    syncSelfDeviceToCloud(store.authToken, true).catch(() => {});
  }
  return {
    ok: true,
    quickAccessEnabled: store.quickAccessEnabled,
    fixedPassword: store.fixedPassword,
    message: enabled ? '已开启本机快捷访问（固定密码已同步生效）' : '已关闭快捷访问，切回随机密码',
  };
});

ipcMain.handle('engine:connect', async (_e, payload: { id: string; mode: 'desktop' | 'file' | 'view'; password?: string; alias?: string }) => {
  return connectRemoteSession(payload);
});

ipcMain.handle('hud:get-state', () => {
  if (!activeHudSession) return null;
  return {
    remoteId: activeHudSession.remoteId,
    alias: activeHudSession.alias,
    mode: activeHudSession.mode,
    startedAt: activeHudSession.startedAt,
  };
});

ipcMain.handle('hud:set-collapsed', (_e, collapsed: boolean) => {
  positionHudWindow(Boolean(collapsed));
  return true;
});

ipcMain.handle('hud:show-main', () => {
  showMainWindow();
  return true;
});

ipcMain.handle('hud:disconnect', () => {
  const pid = activeHudSession?.pid;
  if (mobileSessionActive) {
    mobileSessionActive = false;
    mobileHost?.disconnectActiveSession();
  }
  closeSessionHud();
  if (pid) {
    try {
      process.kill(pid);
    } catch {
      // already exited
    }
  }
  rotateRandomPasswordIfNeeded().catch(() => {});
  return true;
});

ipcMain.handle('phone-viewer:get-state', () => {
  return getSafePhoneViewerState();
});

ipcMain.handle('phone-viewer:reconnect', async () => {
  if (!activePhoneSession) {
    return { ok: false, error: '当前没有可重连的手机会话' };
  }
  const res = await backendFetch<{
    ok?: boolean;
    verified?: boolean | null;
    hostOnline?: boolean;
    sessionTicket?: string;
    message?: string;
  }>('/api/v1/devices/verify-password', {
    method: 'POST',
    body: {
      remoteId: activePhoneSession.remoteId,
      passwordHash: activePhoneSession.passwordHash,
      mode: activePhoneSession.mode,
    },
  });
  if (!res.ok || res.data?.verified === false) {
    return { ok: false, error: res.data?.message || '重新验证连接失败，请核对手机端密码后重试' };
  }
  if (res.data?.hostOnline === false) {
    return { ok: false, error: '目标手机当前已离线，请确认手机端保持「允许被控」开启' };
  }
  if (!res.data?.sessionTicket) {
    return { ok: false, error: '无法刷新加密会话凭据，请稍后重试' };
  }
  activePhoneSession.sessionTicket = res.data.sessionTicket;
  return { ok: true, sessionTicket: res.data.sessionTicket };
});

ipcMain.handle('phone-viewer:close', () => {
  closePhoneViewerWindow();
  return true;
});

// ============ AUTH ============
ipcMain.handle('auth:send-register-code', async (_e, email: string) => {
  const res = await backendFetch<{ ok?: boolean; message?: string }>('/api/v1/auth/send-register-code', {
    method: 'POST',
    body: { email },
  });
  return { ok: res.ok, message: res.data.message || (res.ok ? '验证码已发送' : '发送失败') };
});

ipcMain.handle('auth:register', async (_e, payload: { username: string; email: string; emailCode: string; password: string }) => {
  const deviceId = await getDeviceId();
  const res = await backendFetch<{ token?: string; user?: PersistedUser; message?: string }>('/api/v1/auth/register', {
    method: 'POST',
    body: {
      ...payload,
      deviceId,
      deviceName: os.hostname(),
      osInfo: `${os.type()} ${os.release()}`,
    },
  });
  if (res.ok && res.data.token && res.data.user) {
    const store = loadStore();
    store.authToken = res.data.token;
    store.authUser = res.data.user;
    saveStore(store);
    await mergeLocalDevicesToCloud(res.data.token);
    await syncSelfDeviceToCloud(res.data.token, false);
    return { ok: true, user: res.data.user };
  }
  return { ok: false, message: res.data.message || '注册失败' };
});

ipcMain.handle('auth:login', async (_e, payload: { account: string; password: string }) => {
  const deviceId = await getDeviceId();
  const res = await backendFetch<{ token?: string; user?: PersistedUser; message?: string }>('/api/v1/auth/login', {
    method: 'POST',
    body: {
      ...payload,
      deviceId,
      deviceName: os.hostname(),
      osInfo: `${os.type()} ${os.release()}`,
    },
  });
  if (res.ok && res.data.token && res.data.user) {
    const store = loadStore();
    store.authToken = res.data.token;
    store.authUser = res.data.user;
    saveStore(store);
    await mergeLocalDevicesToCloud(res.data.token);
    await syncSelfDeviceToCloud(res.data.token, false);
    return { ok: true, user: res.data.user };
  }
  return { ok: false, message: res.data.message || '账号或密码错误' };
});

ipcMain.handle('auth:forgot-password', async (_e, email: string) => {
  const res = await backendFetch<{ ok?: boolean; message?: string; devCode?: string }>('/api/v1/auth/forgot-password', {
    method: 'POST',
    body: { email },
  });
  return { ok: res.ok, message: res.data.message || '操作失败', devCode: res.data.devCode };
});

ipcMain.handle('auth:reset-password', async (_e, payload: { email: string; code: string; newPassword: string }) => {
  const res = await backendFetch<{ ok?: boolean; message?: string }>('/api/v1/auth/reset-password', {
    method: 'POST',
    body: payload,
  });
  return { ok: res.ok, message: res.data.message || '重置失败' };
});

ipcMain.handle('auth:change-password', async (_e, payload: { oldPassword: string; newPassword: string }) => {
  const store = loadStore();
  const res = await backendFetch<{ ok?: boolean; token?: string; message?: string }>('/api/v1/auth/change-password', {
    method: 'POST',
    token: store.authToken,
    body: payload,
  });
  if (isAuthExpired(res)) {
    clearStaleAuth();
    return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
  }
  if (res.ok && res.data.token) {
    store.authToken = res.data.token;
    saveStore(store);
  }
  return { ok: res.ok, message: res.data.message || '修改失败' };
});

ipcMain.handle('auth:me', async (_e, opts?: { page?: number; pageSize?: number; status?: string }) => {
  const store = loadStore();
  if (!store.authToken) return { ok: false, unauthorized: true, user: null, recentLogins: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 } };
  const qs = new URLSearchParams({
    page: String(opts?.page || 1),
    pageSize: String(opts?.pageSize || 10),
    status: String(opts?.status || 'all'),
  });
  const res = await backendFetch<{
    user?: PersistedUser;
    recentLogins?: unknown[];
    pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/api/v1/auth/me?${qs.toString()}`, {
    token: store.authToken,
  });
  if (isAuthExpired(res)) {
    clearStaleAuth();
    return { ok: false, unauthorized: true, user: null, recentLogins: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 } };
  }
  if (res.ok && res.data.user) {
    store.authUser = res.data.user;
    saveStore(store);
    return {
      ok: true,
      user: res.data.user,
      recentLogins: res.data.recentLogins || [],
      pagination: res.data.pagination || { page: 1, pageSize: 10, total: 0, totalPages: 1 },
    };
  }
  return { ok: false, user: store.authUser || null, recentLogins: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 } };
});

ipcMain.handle('auth:logout', async () => {
  const token = loadStore().authToken;
  if (token) {
    await backendFetch('/api/v1/auth/logout', { method: 'POST', token }).catch(() => {});
  }
  lastCloudDevicesCache = null;
  clearStaleAuth();
  return { ok: true };
});

ipcMain.handle('auth:sessions', async () => {
  const store = loadStore();
  if (!store.authToken) return { ok: false, unauthorized: true, sessions: [] };
  const res = await backendFetch<{ sessions?: unknown[] }>('/api/v1/auth/sessions', { token: store.authToken });
  if (isAuthExpired(res)) {
    clearStaleAuth();
    return { ok: false, unauthorized: true, sessions: [] };
  }
  return { ok: res.ok, sessions: res.data.sessions || [] };
});

ipcMain.handle('auth:revoke-session', async (_e, sessionId: number) => {
  const store = loadStore();
  if (!store.authToken) return { ok: false, unauthorized: true };
  const res = await backendFetch<{ ok?: boolean; revokedSelf?: boolean; message?: string }>(
    `/api/v1/auth/sessions/${sessionId}`,
    { method: 'DELETE', token: store.authToken }
  );
  if (isAuthExpired(res)) {
    clearStaleAuth();
    return { ok: false, unauthorized: true };
  }
  if (res.ok && res.data.revokedSelf) {
    clearStaleAuth();
  }
  return { ok: res.ok, revokedSelf: Boolean(res.data.revokedSelf), message: res.data.message || '该设备已强制下线' };
});

ipcMain.handle('sessions:me', async (_e, opts?: { page?: number; pageSize?: number }) => {
  const store = loadStore();
  if (!store.authToken) {
    return { ok: false, unauthorized: true, sessions: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 } };
  }
  const qs = new URLSearchParams({
    page: String(opts?.page || 1),
    pageSize: String(opts?.pageSize || 10),
  });
  const res = await backendFetch<{
    sessions?: unknown[];
    pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/api/v1/sessions/me?${qs.toString()}`, { token: store.authToken });
  if (isAuthExpired(res)) {
    clearStaleAuth();
    return { ok: false, unauthorized: true, sessions: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 } };
  }
  return {
    ok: res.ok,
    sessions: res.data.sessions || [],
    pagination: res.data.pagination || { page: 1, pageSize: 10, total: 0, totalPages: 1 },
  };
});

// ============ DEVICES & GROUPS (SQLite Paginated) ============
let lastCloudDevicesCache: {
  userId: number;
  devices: unknown[];
  groups: { id: number; name: string }[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
} | null = null;

ipcMain.handle(
  'devices:list',
  async (_e, opts?: { page?: number; pageSize?: number; q?: string; filter?: string; group?: string }) => {
    const store = loadStore();
    const page = Math.max(1, Number(opts?.page || 1));
    const pageSize = Math.max(1, Number(opts?.pageSize || 10));

    if (store.authToken) {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        q: String(opts?.q || ''),
        filter: String(opts?.filter || 'all'),
        group: String(opts?.group || 'all'),
      });
      const res = await backendFetch<{
        devices?: unknown[];
        groups?: { id: number; name: string }[];
        pagination?: { page: number; pageSize: number; total: number; totalPages: number };
        message?: string;
      }>(`/api/v1/devices?${qs.toString()}`, { token: store.authToken });

      if (isAuthExpired(res)) {
        lastCloudDevicesCache = null;
        clearStaleAuth();
        return {
          ok: false,
          unauthorized: true,
          devices: [],
          groups: store.localGroups.map((name, idx) => ({ id: idx + 1, name })),
          pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
        };
      }
      if (res.ok) {
        const result = {
          devices: res.data.devices || [],
          groups: res.data.groups || [],
          pagination: res.data.pagination || { page, pageSize, total: (res.data.devices || []).length, totalPages: 1 },
        };
        if (store.authUser?.id) {
          lastCloudDevicesCache = { userId: store.authUser.id, ...result };
        }
        return { ok: true, ...result };
      }
      // Never wipe a logged-in user's device list to empty guest localDevices on transient network errors
      if (lastCloudDevicesCache && store.authUser?.id === lastCloudDevicesCache.userId) {
        return {
          ok: true,
          stale: true,
          devices: lastCloudDevicesCache.devices,
          groups: lastCloudDevicesCache.groups,
          pagination: lastCloudDevicesCache.pagination,
        };
      }
      return {
        ok: false,
        message: res.data?.message || '云端设备列表拉取失败，请检查网络后重试',
        devices: [],
        groups: store.localGroups.map((name, idx) => ({ id: idx + 1, name })),
        pagination: { page: 1, pageSize, total: 0, totalPages: 1 },
      };
    }

    // Guest local fallback with same pagination contract
    const q = String(opts?.q || '').trim().toLowerCase();
    const filter = String(opts?.filter || 'all');
    const group = String(opts?.group || 'all');
    const filtered = store.localDevices.filter((d) => {
      if (filter === 'online' && !d.isOnline) return false;
      if (filter === 'quick' && !d.hasQuickAccess) return false;
      if (group !== 'all' && d.groupName !== group) return false;
      if (!q) return true;
      return d.name.toLowerCase().includes(q) || d.remoteId.includes(q.replace(/\s+/g, '')) || d.groupName.toLowerCase().includes(q);
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const sliced = filtered.slice((page - 1) * pageSize, page * pageSize);

    return {
      ok: true,
      devices: sliced,
      groups: store.localGroups.map((name, idx) => ({ id: idx + 1, name })),
      pagination: { page, pageSize, total, totalPages },
    };
  }
);

ipcMain.handle(
  'devices:add',
  async (
    _e,
    payload: { name: string; remoteId: string; groupId?: number | null; groupName?: string; quickPassword?: string; description?: string }
  ) => {
    const cleanId = payload.remoteId.replace(/\D/g, '');
    const localId = await getDeviceId().catch(() => '');
    if (localId && cleanId === localId) {
      return { ok: false, message: '登录账号后本机将自动同步到云端列表，无需手动添加本机' };
    }
    const store = loadStore();
    if (store.authToken) {
      const res = await backendFetch<{ ok?: boolean; message?: string }>('/api/v1/devices', {
        method: 'POST',
        token: store.authToken,
        body: payload as Record<string, unknown>,
      });
      if (isAuthExpired(res)) {
        clearStaleAuth();
        return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录账号' };
      }
      return { ok: res.ok, message: res.data.message || (res.ok ? '设备已添加至云端' : '添加失败') };
    }
    if (!payload.name.trim() || cleanId.length < 6) {
      return { ok: false, message: '请填写设备名称与有效设备 ID' };
    }
    const groupName = (payload.groupName || '我的电脑').trim();
    if (!store.localGroups.includes(groupName)) store.localGroups.push(groupName);
    const dup = store.localDevices.find((d) => d.remoteId === cleanId);
    if (dup) {
      dup.name = payload.name.trim();
      dup.groupName = groupName;
      dup.quickPassword = (payload.quickPassword || '').trim();
      dup.hasQuickAccess = Boolean(dup.quickPassword);
      dup.description = payload.description || '';
      dup.lastSeenAt = new Date().toISOString();
      saveStore(store);
      return { ok: true, message: '该设备已存在，已更新信息' };
    }
    store.localDevices.unshift({
      id: `local-${Date.now()}`,
      groupName,
      name: payload.name.trim(),
      remoteId: cleanId,
      quickPassword: (payload.quickPassword || '').trim(),
      hasQuickAccess: Boolean(payload.quickPassword && payload.quickPassword.trim()),
      description: payload.description || '',
      osName: 'Windows',
      isOnline: false,
      lastSeenAt: new Date().toISOString(),
    });
    saveStore(store);
    return { ok: true, message: '设备已添加到本地列表' };
  }
);

ipcMain.handle(
  'devices:update',
  async (
    _e,
    id: number | string,
    payload: { name?: string; groupId?: number | null; groupName?: string; quickPassword?: string; description?: string; isFavorite?: boolean }
  ) => {
    const store = loadStore();
    if (store.authToken) {
      const numId = Number(id);
      if (!Number.isInteger(numId) || numId <= 0) {
        return { ok: false, message: '无效的设备 ID' };
      }
      const res = await backendFetch<{ ok?: boolean; message?: string }>(`/api/v1/devices/${numId}`, {
        method: 'PUT',
        token: store.authToken,
        body: payload as Record<string, unknown>,
      });
      if (isAuthExpired(res)) {
        clearStaleAuth();
        return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
      }
      return { ok: res.ok, message: res.ok ? '设备信息已更新' : res.data.message || '更新失败' };
    }
    const target = store.localDevices.find((d) => d.id === id);
    if (target) {
      if (payload.name !== undefined) target.name = payload.name.trim();
      if (payload.groupName !== undefined) target.groupName = payload.groupName.trim();
      if (payload.description !== undefined) target.description = payload.description;
      if (payload.isFavorite !== undefined) target.isFavorite = Boolean(payload.isFavorite);
      if (payload.quickPassword !== undefined) {
        target.quickPassword = payload.quickPassword.trim();
        target.hasQuickAccess = Boolean(target.quickPassword);
      }
      saveStore(store);
    }
    return { ok: true, message: '设备信息已更新' };
  }
);

ipcMain.handle(
  'devices:batch',
  async (
    _e,
    payload: { action: 'delete' | 'move_group'; ids: Array<number | string>; groupId?: number | null; groupName?: string }
  ) => {
    const store = loadStore();
    if (store.authToken) {
      const numIds = payload.ids.filter((x): x is number => typeof x === 'number');
      const res = await backendFetch<{ ok?: boolean; affected?: number; message?: string }>('/api/v1/devices/batch', {
        method: 'POST',
        token: store.authToken,
        body: { action: payload.action, ids: numIds, groupId: payload.groupId, groupName: payload.groupName },
      });
      if (isAuthExpired(res)) {
        clearStaleAuth();
        return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
      }
      return { ok: res.ok, affected: res.data.affected || 0, message: res.data.message || '批量操作完成' };
    }
    const idSet = new Set(payload.ids.map(String));
    if (payload.action === 'delete') {
      const before = store.localDevices.length;
      store.localDevices = store.localDevices.filter((d) => !idSet.has(String(d.id)));
      saveStore(store);
      return { ok: true, affected: before - store.localDevices.length, message: `已删除 ${before - store.localDevices.length} 台设备` };
    }
    if (payload.action === 'move_group' && payload.groupName) {
      let count = 0;
      for (const d of store.localDevices) {
        if (idSet.has(String(d.id))) {
          d.groupName = payload.groupName;
          count += 1;
        }
      }
      saveStore(store);
      return { ok: true, affected: count, message: `已移动 ${count} 台设备至「${payload.groupName}」` };
    }
    return { ok: false, message: '无效批量操作' };
  }
);

ipcMain.handle('devices:delete', async (_e, id: number | string) => {
  const store = loadStore();
  if (store.authToken) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) {
      return { ok: false, message: '无效的设备 ID' };
    }
    const res = await backendFetch<{ ok?: boolean; message?: string }>(`/api/v1/devices/${numId}`, {
      method: 'DELETE',
      token: store.authToken,
    });
    if (isAuthExpired(res)) {
      clearStaleAuth();
      return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
    }
    return { ok: res.ok, message: res.ok ? '已移除远程设备' : res.data?.message || '删除设备失败，请稍后重试' };
  }
  store.localDevices = store.localDevices.filter((d) => d.id !== id);
  saveStore(store);
  return { ok: true, message: '已移除远程设备' };
});

ipcMain.handle('groups:add', async (_e, name: string) => {
  const clean = name.trim();
  if (!clean) return { ok: false, message: '分组名称不能为空' };
  const store = loadStore();
  if (store.authToken) {
    const res = await backendFetch<{ message?: string }>('/api/v1/groups', {
      method: 'POST',
      token: store.authToken,
      body: { name: clean },
    });
    if (isAuthExpired(res)) {
      clearStaleAuth();
      return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
    }
    return { ok: res.ok, message: res.ok ? '分组已创建' : res.data.message || '创建失败' };
  }
  if (!store.localGroups.includes(clean)) {
    store.localGroups.push(clean);
    saveStore(store);
  }
  return { ok: true, message: '分组已创建' };
});

ipcMain.handle('groups:rename', async (_e, id: number, name: string, oldName?: string) => {
  const clean = name.trim();
  if (!clean) return { ok: false, message: '分组名称不能为空' };
  const store = loadStore();
  if (store.authToken) {
    const res = await backendFetch<{ message?: string }>(`/api/v1/groups/${id}`, {
      method: 'PUT',
      token: store.authToken,
      body: { name: clean },
    });
    if (isAuthExpired(res)) {
      clearStaleAuth();
      return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
    }
    return { ok: res.ok, message: res.ok ? '分组已重命名' : res.data.message || '重命名失败' };
  }
  if (oldName) {
    store.localGroups = store.localGroups.map((g) => (g === oldName ? clean : g));
    store.localDevices.forEach((d) => {
      if (d.groupName === oldName) d.groupName = clean;
    });
    saveStore(store);
  }
  return { ok: true, message: '分组已重命名' };
});

ipcMain.handle('groups:delete', async (_e, id: number, name?: string) => {
  const store = loadStore();
  if (store.authToken) {
    const res = await backendFetch<{ message?: string }>(`/api/v1/groups/${id}`, {
      method: 'DELETE',
      token: store.authToken,
    });
    if (isAuthExpired(res)) {
      clearStaleAuth();
      return { ok: false, unauthorized: true, message: '登录会话已失效，请重新登录' };
    }
    return { ok: res.ok, message: res.ok ? '分组已删除（名下设备已归入未分组）' : res.data.message || '删除失败' };
  }
  if (name) {
    store.localGroups = store.localGroups.filter((g) => g !== name);
    store.localDevices.forEach((d) => {
      if (d.groupName === name) d.groupName = '未分组';
    });
    saveStore(store);
  }
  return { ok: true, message: '分组已删除' };
});
