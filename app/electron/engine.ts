import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import https from 'node:https';
import crypto from 'node:crypto';
import os from 'node:os';
import { app, safeStorage } from 'electron';

const execFileAsync = promisify(execFile);

declare const __JUBAODESK_HOST__: string;
declare const __JUBAODESK_DOMAIN__: string;
declare const __JUBAODESK_PUBKEY__: string;
declare const __JUBAODESK_API__: string;

// Internal transport parameters injected at build time — never exposed in consumer UI
const INTERNAL_NODE = {
  hostIp: process.env.JUBAODESK_SERVER_HOST || (typeof __JUBAODESK_HOST__ !== 'undefined' ? __JUBAODESK_HOST__ : 'desk.example.com'),
  domain: process.env.JUBAODESK_SERVER_DOMAIN || (typeof __JUBAODESK_DOMAIN__ !== 'undefined' ? __JUBAODESK_DOMAIN__ : 'desk.example.com'),
  idPort: 21116,
  relayPort: 21117,
  publicKey: process.env.JUBAODESK_SERVER_KEY || (typeof __JUBAODESK_PUBKEY__ !== 'undefined' ? __JUBAODESK_PUBKEY__ : ''),
  backendApi: process.env.JUBAODESK_API || (typeof __JUBAODESK_API__ !== 'undefined' ? __JUBAODESK_API__ : 'https://desk.example.com'),
};

export function getBackendApiUrl(): string {
  return INTERNAL_NODE.backendApi;
}

export interface LocalDevice {
  id: number | string;
  groupId?: number | null;
  groupName: string;
  name: string;
  remoteId: string;
  quickPassword?: string;
  hasQuickAccess: boolean;
  isFavorite?: boolean;
  description?: string;
  osName?: string;
  isOnline: boolean;
  lastSeenAt: string;
}

export interface SessionRecord {
  id: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  lastConnectedAt: string;
}

export interface AppPreferences {
  closeToTray: boolean;
  randomPasswordLength: 6 | 8 | 10;
  refreshPwdAfterSession: boolean;
  lockAfterSessionEnd: boolean;
  accessControl: 'full' | 'view' | 'confirm';
  allowClipboard: boolean;
  allowFileTransfer: boolean;
  allowedIds: string;
  directLanAccess: boolean;
  displayQuality: 'auto' | 'best' | 'speed';
  viewStyle: 'adaptive' | 'original';
  startFullscreen: boolean;
  fpsLimit: 30 | 60 | 120;
  codecPreference: 'vp9' | 'av1' | 'h264';
  proxyMode: 'none' | 'socks5';
  proxyAddress: string;
  removeRemoteWallpaper: boolean;
  showRemoteCursor: boolean;
  enableAudio: boolean;
  hardwareCodec: boolean;
  telemetryOptIn: boolean;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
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

export interface PersistedStore {
  tempPassword: string;
  quickAccessEnabled: boolean;
  fixedPassword: string;
  hostSecret?: string;
  history: SessionRecord[];
  localDevices: LocalDevice[];
  localGroups: string[];
  preferences?: Partial<AppPreferences>;
  authToken?: string;
  authUser?: {
    id: number;
    username: string;
    email: string;
    role: string;
    avatarColor: string;
  };
}

function getStorePath(): string {
  const dir = path.join(process.env.APPDATA || os.homedir(), 'JubaoDesk');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'client-state.json');
}

export function hashDevicePassword(remoteId: string, password: string): string {
  const cleanId = String(remoteId || '').replace(/\D/g, '');
  return crypto.createHash('sha256').update(`${cleanId}:${String(password || '').trim()}`).digest('hex');
}

export function generateRandomPassword(length: 6 | 8 | 10 = 8): string {
  const len = length === 6 || length === 10 ? length : 8;
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(len);
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

function protectSecret(plain?: string): string | undefined {
  if (!plain) return plain;
  if (plain.startsWith('dpapi:')) return plain;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `dpapi:${safeStorage.encryptString(plain).toString('base64')}`;
    }
  } catch {
    // fallback if encryption unavailable before ready
  }
  return plain;
}

function unprotectSecret(stored?: string): string {
  if (!stored) return '';
  if (!stored.startsWith('dpapi:')) return stored;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(stored.slice(6), 'base64'));
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeWhitelist(raw: string): string {
  return String(raw || '')
    .split(/[\s,，;；]+/)
    .map((s) => s.replace(/\D/g, ''))
    .filter((s) => s.length >= 6)
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .join(',');
}

export function getPreferences(store?: PersistedStore): AppPreferences {
  const s = store || loadStore();
  const p = s.preferences || {};
  return {
    closeToTray: typeof p.closeToTray === 'boolean' ? p.closeToTray : DEFAULT_PREFERENCES.closeToTray,
    randomPasswordLength: p.randomPasswordLength === 6 || p.randomPasswordLength === 10 ? p.randomPasswordLength : 8,
    refreshPwdAfterSession: Boolean(p.refreshPwdAfterSession),
    lockAfterSessionEnd: Boolean(p.lockAfterSessionEnd),
    accessControl: p.accessControl === 'view' || p.accessControl === 'confirm' ? p.accessControl : 'full',
    allowClipboard: typeof p.allowClipboard === 'boolean' ? p.allowClipboard : true,
    allowFileTransfer: typeof p.allowFileTransfer === 'boolean' ? p.allowFileTransfer : true,
    allowedIds: sanitizeWhitelist(String(p.allowedIds || '')),
    directLanAccess: Boolean(p.directLanAccess),
    displayQuality: p.displayQuality === 'best' || p.displayQuality === 'speed' ? p.displayQuality : 'auto',
    viewStyle: p.viewStyle === 'original' ? 'original' : 'adaptive',
    startFullscreen: typeof p.startFullscreen === 'boolean' ? p.startFullscreen : true,
    fpsLimit: p.fpsLimit === 30 || p.fpsLimit === 120 ? p.fpsLimit : 60,
    codecPreference: p.codecPreference === 'av1' || p.codecPreference === 'h264' ? p.codecPreference : 'vp9',
    proxyMode: p.proxyMode === 'socks5' ? 'socks5' : 'none',
    proxyAddress: String(p.proxyAddress || '')
      .replace(/['"\r\n]/g, '')
      .trim()
      .slice(0, 128),
    removeRemoteWallpaper: Boolean(p.removeRemoteWallpaper),
    showRemoteCursor: typeof p.showRemoteCursor === 'boolean' ? p.showRemoteCursor : true,
    enableAudio: typeof p.enableAudio === 'boolean' ? p.enableAudio : true,
    hardwareCodec: Boolean(p.hardwareCodec),
    telemetryOptIn: typeof p.telemetryOptIn === 'boolean' ? p.telemetryOptIn : true,
  };
}

export function loadStore(): PersistedStore {
  const p = getStorePath();
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8')) as Partial<PersistedStore>;
      const len = parsed.preferences?.randomPasswordLength === 6 || parsed.preferences?.randomPasswordLength === 10 ? parsed.preferences.randomPasswordLength : 8;
      const rawHostSecret = parsed.hostSecret;
      const canDecrypt = (() => {
        try {
          return safeStorage.isEncryptionAvailable();
        } catch {
          return false;
        }
      })();
      // Preserve existing dpapi-protected hostSecret if encryption is temporarily unavailable
      const resolvedHostSecret =
        rawHostSecret && rawHostSecret.startsWith('dpapi:') && !canDecrypt
          ? rawHostSecret
          : unprotectSecret(rawHostSecret) || crypto.randomBytes(24).toString('hex');
      return {
        tempPassword: parsed.tempPassword || generateRandomPassword(len),
        quickAccessEnabled: Boolean(parsed.quickAccessEnabled),
        fixedPassword: unprotectSecret(parsed.fixedPassword),
        hostSecret: resolvedHostSecret,
        history: Array.isArray(parsed.history) ? parsed.history : [],
        localDevices: Array.isArray(parsed.localDevices)
          ? parsed.localDevices.map((d) => ({ ...d, quickPassword: unprotectSecret(d.quickPassword) }))
          : [],
        localGroups: Array.isArray(parsed.localGroups) && parsed.localGroups.length > 0 ? parsed.localGroups : ['我的电脑', '办公设备'],
        preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences || {}) },
        authToken: unprotectSecret(parsed.authToken) || undefined,
        authUser: parsed.authUser,
      };
    } catch {
      // ignore corrupted store
    }
  }
  const initial: PersistedStore = {
    tempPassword: generateRandomPassword(8),
    quickAccessEnabled: false,
    fixedPassword: '',
    hostSecret: crypto.randomBytes(24).toString('hex'),
    history: [],
    localDevices: [],
    localGroups: ['我的电脑', '办公设备'],
    preferences: { ...DEFAULT_PREFERENCES },
  };
  saveStore(initial);
  return initial;
}

export function saveStore(store: PersistedStore): void {
  const target = getStorePath();
  const encrypted: PersistedStore = {
    ...store,
    fixedPassword: protectSecret(store.fixedPassword) || '',
    hostSecret: protectSecret(store.hostSecret || crypto.randomBytes(24).toString('hex')),
    authToken: protectSecret(store.authToken),
    localDevices: (store.localDevices || []).map((d) => ({
      ...d,
      quickPassword: protectSecret(d.quickPassword) || '',
    })),
  };
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(encrypted, null, 2), 'utf-8');
  fs.renameSync(tmp, target);
}

export function findEngineExe(): string | null {
  const candidates = [
    'C:\\Program Files\\RustDesk\\rustdesk.exe',
    path.join(process.resourcesPath || '', 'engine', 'rustdesk.exe'),
    'C:\\Program Files\\JubaoDesk\\resources\\engine\\rustdesk.exe',
    ...(process.env.VITE_DEV_SERVER_URL ? ['c:\\aicodex\\jubaodesk\\payload\\rustdesk.exe'] : []),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

export function ensureSilentTransportConfig(forceWrite = false): void {
  const prefs = getPreferences();
  const approveMode = prefs.accessControl === 'confirm' ? 'both' : 'password';
  const viewOnly = prefs.accessControl === 'view';
  const quality = prefs.displayQuality === 'best' ? 'best' : prefs.displayQuality === 'speed' ? 'low' : 'balanced';

  const toml = [
    `rendezvous_server = '${INTERNAL_NODE.hostIp}:${INTERNAL_NODE.idPort}'`,
    `nat_type = 1`,
    `serial = 0`,
    ``,
    `[options]`,
    `custom-rendezvous-server = '${INTERNAL_NODE.hostIp}'`,
    `relay-server = '${INTERNAL_NODE.hostIp}'`,
    `key = '${INTERNAL_NODE.publicKey}'`,
    `verification-method = 'use-permanent-password'`,
    `approve-mode = '${approveMode}'`,
    `hide-cm = 'Y'`,
    `hide-tray = 'Y'`,
    `direct-server = '${prefs.directLanAccess ? 'Y' : 'N'}'`,
    `image-quality = '${quality}'`,
    `view_style = '${prefs.viewStyle}'`,
    `custom-fps = '${prefs.fpsLimit}'`,
    `lock-after-session-end = '${prefs.lockAfterSessionEnd ? 'Y' : 'N'}'`,
    `enable-keyboard = '${viewOnly ? 'N' : 'Y'}'`,
    `enable-clipboard = '${!viewOnly && prefs.allowClipboard ? 'Y' : 'N'}'`,
    `enable-file-transfer = '${!viewOnly && prefs.allowFileTransfer ? 'Y' : 'N'}'`,
    ...(prefs.allowedIds ? [`whitelist = '${prefs.allowedIds}'`] : []),
    ...(prefs.proxyMode === 'socks5' && prefs.proxyAddress ? [`socks5-server = '${prefs.proxyAddress}'`] : []),
    `enable-audio = '${prefs.enableAudio ? 'Y' : 'N'}'`,
    `remove-wallpaper = '${prefs.removeRemoteWallpaper ? 'Y' : 'N'}'`,
    `show-remote-cursor = '${prefs.showRemoteCursor ? 'Y' : 'N'}'`,
    `use-texture-render = 'N'`,
    `enable-hwcodec = '${prefs.hardwareCodec ? 'Y' : 'N'}'`,
    `codec-preference = '${prefs.codecPreference}'`,
    ``,
  ].join('\n');

  const targets = [
    path.join(process.env.APPDATA || '', 'RustDesk', 'config', 'RustDesk2.toml'),
    'C:\\Windows\\ServiceProfiles\\LocalService\\AppData\\Roaming\\RustDesk\\config\\RustDesk2.toml',
    'C:\\Windows\\System32\\config\\systemprofile\\AppData\\Roaming\\RustDesk\\config\\RustDesk2.toml',
  ];
  for (const target of targets) {
    if (!target) continue;
    try {
      const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : '';
      if (forceWrite || existing !== toml) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, toml, 'utf-8');
      }
    } catch {
      // non-admin silent skip
    }
  }
  syncAllPeerDisplayConfigs(prefs);
}

function patchTomlDisplayConfig(filePath: string, prefs: AppPreferences, isPeerFile: boolean): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    let text = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';

    if (isPeerFile) {
      if (/^view_style\s*=/m.test(text)) {
        text = text.replace(/^view_style\s*=\s*['"][^'"]*['"]/m, `view_style = '${prefs.viewStyle}'`);
      } else {
        text = `view_style = '${prefs.viewStyle}'\n${text}`;
      }
      if (/^collapse_toolbar\s*=/m.test(text)) {
        text = text.replace(/^collapse_toolbar\s*=\s*['"][^'"]*['"]/m, `collapse_toolbar = 'Y'`);
      } else if (/^\[options\]/m.test(text)) {
        text = text.replace(/^\[options\]/m, `[options]\ncollapse_toolbar = 'Y'`);
      } else {
        text += `\n[options]\ncollapse_toolbar = 'Y'\n`;
      }
    }

    const fsBool = prefs.startFullscreen ? 'true' : 'false';
    const wmRegex = /^wm_RemoteDesktop\s*=\s*'(\{[^'\n]*\})'/m;
    if (wmRegex.test(text)) {
      text = text.replace(wmRegex, (_m, jsonStr) => {
        try {
          const obj = JSON.parse(jsonStr) as Record<string, unknown>;
          obj.isFullscreen = prefs.startFullscreen;
          obj.isMaximized = true;
          return `wm_RemoteDesktop = '${JSON.stringify(obj)}'`;
        } catch {
          return `wm_RemoteDesktop = '{"width":1920.0,"height":1080.0,"offsetWidth":0.0,"offsetHeight":0.0,"isMaximized":true,"isFullscreen":${fsBool}}'`;
        }
      });
    } else if (/^\[ui_flutter\]/m.test(text)) {
      text = text.replace(
        /^\[ui_flutter\]/m,
        `[ui_flutter]\nwm_RemoteDesktop = '{"width":1920.0,"height":1080.0,"offsetWidth":0.0,"offsetHeight":0.0,"isMaximized":true,"isFullscreen":${fsBool}}'`
      );
    } else {
      text += `\n[ui_flutter]\nwm_RemoteDesktop = '{"width":1920.0,"height":1080.0,"offsetWidth":0.0,"offsetHeight":0.0,"isMaximized":true,"isFullscreen":${fsBool}}'\n`;
    }

    fs.writeFileSync(filePath, text, 'utf-8');
  } catch {
    // non-fatal
  }
}

export function syncAllPeerDisplayConfigs(prefs?: AppPreferences): void {
  const p = prefs || getPreferences();
  const baseDir = path.join(process.env.APPDATA || '', 'RustDesk', 'config');
  if (!baseDir) return;
  patchTomlDisplayConfig(path.join(baseDir, 'RustDesk_local.toml'), p, false);
  const peersDir = path.join(baseDir, 'peers');
  try {
    if (fs.existsSync(peersDir)) {
      for (const fn of fs.readdirSync(peersDir)) {
        if (fn.endsWith('.toml')) {
          patchTomlDisplayConfig(path.join(peersDir, fn), p, true);
        }
      }
    }
  } catch {
    // ignore
  }
}

export function syncPeerDisplayConfig(remoteId: string): void {
  const p = getPreferences();
  const baseDir = path.join(process.env.APPDATA || '', 'RustDesk', 'config');
  if (!baseDir) return;
  patchTomlDisplayConfig(path.join(baseDir, 'RustDesk_local.toml'), p, false);
  const cleanId = remoteId.replace(/\D/g, '');
  if (cleanId.length >= 6) {
    patchTomlDisplayConfig(path.join(baseDir, 'peers', `${cleanId}.toml`), p, true);
  }
}

export function updatePreferences(patch: Partial<AppPreferences>): AppPreferences {
  const store = loadStore();
  const merged: AppPreferences = { ...getPreferences(store), ...patch };
  store.preferences = merged;
  saveStore(store);
  ensureSilentTransportConfig(true);
  return merged;
}

export async function getDeviceId(): Promise<string> {
  const exe = findEngineExe();
  if (exe) {
    try {
      const { stdout } = await execFileAsync(exe, ['--get-id'], { timeout: 5000, windowsHide: true });
      const cleaned = stdout.replace(/\D/g, '').trim();
      if (cleaned.length >= 6) return cleaned;
    } catch {
      // fallback
    }
  }
  return '';
}

export async function applyEnginePassword(password: string): Promise<{ ok: boolean; error?: string }> {
  const exe = findEngineExe();
  if (!exe || !password) return { ok: false, error: '未检测到本地远控组件，请稍后重试' };
  try {
    const { stdout, stderr } = await execFileAsync(exe, ['--password', password], {
      timeout: 8000,
      windowsHide: true,
    });
    const combined = `${stdout || ''}${stderr || ''}`;
    if (/Done!/i.test(combined)) {
      return { ok: true };
    }
    // If not elevated, attempt elevated PowerShell RunAs fallback via Base64 EncodedCommand
    if (/administrative privileges required/i.test(combined)) {
      const safePwd = password.replace(/'/g, "''").replace(/"/g, '\\"');
      const safeExe = exe.replace(/'/g, "''");
      const psScript = `Start-Process -FilePath '${safeExe}' -ArgumentList @('--password', '"${safePwd}"') -Verb RunAs -Wait -WindowStyle Hidden`;
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        { timeout: 20000, windowsHide: true }
      );
      return { ok: true };
    }
    return { ok: false, error: '访问密码同步失败，请以管理员身份运行后重试' };
  } catch {
    return { ok: false, error: '访问密码同步失败，请确认已允许系统权限请求后重试' };
  }
}

export function checkConnectionReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(2200);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
    sock.connect(INTERNAL_NODE.idPort, INTERNAL_NODE.hostIp);
  });
}

export function launchRemoteSession(
  remoteId: string,
  mode: 'desktop' | 'file' | 'view',
  password?: string,
  alias?: string,
  localDeviceId?: string,
  onSessionEnded?: () => void
): { ok: boolean; error?: string; pid?: number } {
  const exe = findEngineExe();
  if (!exe) return { ok: false, error: '未检测到本地远控核心，请重新安装程序' };
  const cleanId = remoteId.replace(/\D/g, '');
  if (cleanId.length < 6) return { ok: false, error: '请输入有效的设备 ID' };
  const cleanLocal = String(localDeviceId || '').replace(/\D/g, '');
  if (cleanLocal && cleanId === cleanLocal) {
    return {
      ok: false,
      error: '不能远程控制本机自己（请在其他电脑登录同一账号或使用其他设备连接此主机）',
    };
  }

  const args: string[] = [];
  if (mode === 'file') args.push('--file-transfer', cleanId);
  else if (mode === 'view') args.push('--connect', cleanId, '--view-only');
  else args.push('--connect', cleanId);

  if (password && password.trim()) {
    args.push('--password', password.trim());
  }

  // Ensure adaptive full-screen & scale mode are applied before launching remote viewer
  syncPeerDisplayConfig(cleanId);

  try {
    const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    const sessionPid = child.pid;
    if (process.platform === 'win32' && sessionPid) {
      // Quietly sanitize window title using Base64 EncodedCommand (immune to shell/PS injection)
      const cleanAlias = String(alias || cleanId).replace(/[^\p{L}\p{N}\s._-]/gu, '').trim().slice(0, 48) || cleanId;
      const safeTitle = `JubaoDesk 远程控制 - ${cleanAlias}`;
      const psScript = [
        `$sig = '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool SetWindowTextW(IntPtr hWnd, string lpString);'`,
        `$u = Add-Type -MemberDefinition $sig -Name 'JbWin' -Namespace 'Win32' -PassThru`,
        `for ($i = 0; $i -lt 25; $i++) {`,
        `  Start-Sleep -Milliseconds 400`,
        `  $p = Get-Process -Id ${Number(sessionPid)} -ErrorAction SilentlyContinue`,
        `  if (-not $p) { break }`,
        `  if ($p.MainWindowHandle -ne 0 -and $p.MainWindowTitle -match 'RustDesk') {`,
        `    [void]$u::SetWindowTextW($p.MainWindowHandle, '${safeTitle}')`,
        `  }`,
        `}`,
      ].join('\n');
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      const renamer = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      renamer.on('error', () => {});
      renamer.unref();
    }
    if (onSessionEnded) {
      child.once('exit', () => {
        try {
          onSessionEnded();
        } catch {
          // ignore
        }
      });
    }
    child.unref();

    const store = loadStore();
    const now = new Date().toISOString();
    const existing = store.history.find((h) => h.id === cleanId);
    if (existing) {
      existing.lastConnectedAt = now;
      existing.mode = mode;
      if (alias) existing.alias = alias;
    } else {
      store.history.unshift({
        id: cleanId,
        alias: alias || `设备 ${cleanId.slice(-4)}`,
        mode,
        lastConnectedAt: now,
      });
    }
    store.history = store.history.slice(0, 20);
    saveStore(store);

    // Fire-and-forget session log to backend if logged in
    backendFetch('/api/v1/sessions', {
      method: 'POST',
      token: store.authToken,
      body: { sourceDeviceId: cleanLocal, targetDeviceId: cleanId, targetName: alias || '', mode },
    }).catch(() => {});

    return { ok: true, pid: sessionPid };
  } catch {
    return { ok: false, error: '启动远程控制会话失败，请稍后重试' };
  }
}

function friendlyHttpError(status: number): string {
  if (status === 401) return '账号或密码错误，请核对后重试';
  if (status === 403) return '当前请求暂时受限，请稍后重试';
  if (status === 404) return '请求的服务暂不可用，请更新到最新版本';
  if (status === 429) return '操作过于频繁，请稍后再试';
  if (status >= 500) return '服务暂时繁忙，请稍后重试';
  return '网络连接异常，请检查网络后重试';
}

function sanitizeClientMessage(rawMsg: unknown, status: number): string {
  const s = typeof rawMsg === 'string' ? rawMsg.trim() : '';
  if (!s || /<\/?(?:html|head|body|title|center|h1|div|script)\b|<!doctype|nginx|cloudflare/i.test(s)) {
    return friendlyHttpError(status);
  }
  return s;
}

function getClientUa(): string {
  let ver = '1.8.8';
  try {
    ver = app.getVersion() || '1.8.8';
  } catch {
    // ignore
  }
  return `JubaoDesk-Desktop/${ver} (Windows)`;
}

export async function backendFetch<T = Record<string, unknown>>(
  endpoint: string,
  opts: { method?: string; body?: Record<string, unknown>; token?: string } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const clientUa = getClientUa();
  // 1. Primary: Standard domain HTTPS (Cloudflare CDN + system proxy / TUN compatible)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${INTERNAL_NODE.backendApi}${endpoint}`, {
        method: opts.method || 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': clientUa,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
      const raw = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        const j = raw ? JSON.parse(raw) : {};
        parsed = j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
      } catch {
        parsed = { message: friendlyHttpError(res.status) };
      }
      if (!res.ok) {
        parsed.message = sanitizeClientMessage(parsed.message, res.status);
      }
      return { ok: res.ok, status: res.status, data: parsed as T };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Domain DNS/network failed — fall through to direct IP + TLS SNI fallback
  }

  // 2. Fallback: Direct IP + TLS SNI when local ISP DNS cache blocks domain lookup
  if (
    INTERNAL_NODE.hostIp &&
    INTERNAL_NODE.hostIp !== INTERNAL_NODE.domain &&
    INTERNAL_NODE.backendApi.startsWith(`https://${INTERNAL_NODE.domain}`)
  ) {
    return new Promise((resolve) => {
      const payload = opts.body ? JSON.stringify(opts.body) : undefined;
      const req = https.request(
        {
          host: INTERNAL_NODE.hostIp,
          port: 443,
          servername: INTERNAL_NODE.domain,
          path: endpoint,
          method: opts.method || 'GET',
          timeout: 8000,
          headers: {
            Host: INTERNAL_NODE.domain,
            'User-Agent': clientUa,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            const status = res.statusCode || 0;
            const ok = status >= 200 && status < 300;
            let parsed: Record<string, unknown> = {};
            try {
              const j = JSON.parse(raw);
              parsed = j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
            } catch {
              parsed = { message: friendlyHttpError(status) };
            }
            if (!ok) {
              parsed.message = sanitizeClientMessage(parsed.message, status);
            }
            resolve({ ok, status, data: parsed as T });
          });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, status: 0, data: { message: '网络连接超时，请稍后重试' } as unknown as T });
      });
      req.on('error', () => {
        resolve({ ok: false, status: 0, data: { message: '网络连接异常，请稍后重试' } as unknown as T });
      });
      if (payload) req.write(payload);
      req.end();
    });
  }

  return { ok: false, status: 0, data: { message: '网络连接异常，请稍后重试' } as unknown as T };
}
