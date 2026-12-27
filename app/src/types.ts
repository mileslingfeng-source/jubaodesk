export interface AuthUser {
  id: number;
  username: string;
  email: string;
  role: string;
  avatarColor: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface SessionRecord {
  id: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  lastConnectedAt: string;
}

export interface ManagedDevice {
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
  deviceType?: 'windows' | 'android' | 'ios';
  isOnline: boolean;
  lastSeenAt: string;
}

export interface PhoneViewerSessionState {
  remoteId: string;
  alias: string;
  targetType: 'android' | 'ios';
  mode: 'desktop' | 'file' | 'view';
  sessionTicket: string;
  apiBase: string;
}

export interface ActiveSessionRow {
  id: number;
  deviceId: string;
  deviceName: string;
  osInfo: string;
  ip: string;
  country: string;
  city: string;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface ConnectionReportRow {
  id: number;
  source_device_id: string;
  target_device_id: string;
  target_name: string;
  mode: string;
  created_at: string;
}

export interface ActiveRemoteHudState {
  remoteId: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  startedAt: number;
}

export interface DeviceGroup {
  id: number;
  name: string;
}

export interface LoginAuditRow {
  id?: number;
  ip: string;
  country: string;
  region?: string;
  city: string;
  isp?: string;
  device_name: string;
  os_info?: string;
  created_at: string;
  status: string;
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

export interface BootstrapData {
  deviceId: string;
  hostname: string;
  ready: boolean;
  tempPassword: string;
  quickAccessEnabled: boolean;
  fixedPassword: string;
  history: SessionRecord[];
  authUser: AuthUser | null;
  sessionExpired?: boolean;
}

declare global {
  interface Window {
    jubaodesk: {
      minimize: () => Promise<void>;
      maximize: () => Promise<boolean>;
      close: () => Promise<void>;
      copy: (text: string) => Promise<boolean>;
      bootstrap: () => Promise<BootstrapData>;
      readyCheck: () => Promise<{ ready: boolean }>;
      refreshPassword: () => Promise<{ ok?: boolean; tempPassword: string; error?: string }>;
      setQuickAccess: (
        enabled: boolean,
        fixedPassword: string
      ) => Promise<{ ok: boolean; message: string; quickAccessEnabled?: boolean; fixedPassword?: string }>;
      connect: (payload: {
        id: string;
        mode: 'desktop' | 'file' | 'view';
        password?: string;
        alias?: string;
      }) => Promise<{ ok: boolean; needPassword?: boolean; error?: string; history: SessionRecord[] }>;
      sendRegisterCode: (email: string) => Promise<{ ok: boolean; message: string }>;
      register: (payload: { username: string; email: string; emailCode: string; password: string }) => Promise<{
        ok: boolean;
        user?: AuthUser;
        message?: string;
      }>;
      login: (payload: { account: string; password: string }) => Promise<{
        ok: boolean;
        user?: AuthUser;
        message?: string;
      }>;
      forgotPassword: (email: string) => Promise<{ ok: boolean; message: string; devCode?: string }>;
      resetPassword: (payload: { email: string; code: string; newPassword: string }) => Promise<{
        ok: boolean;
        message: string;
      }>;
      changePassword: (payload: { oldPassword: string; newPassword: string }) => Promise<{
        ok: boolean;
        unauthorized?: boolean;
        message: string;
      }>;
      getMe: (opts?: { page?: number; pageSize?: number; status?: string }) => Promise<{
        ok: boolean;
        unauthorized?: boolean;
        user: AuthUser | null;
        recentLogins: LoginAuditRow[];
        pagination: PaginationMeta;
      }>;
      listAuthSessions: () => Promise<{
        ok: boolean;
        unauthorized?: boolean;
        sessions: ActiveSessionRow[];
      }>;
      revokeAuthSession: (sessionId: number) => Promise<{
        ok: boolean;
        unauthorized?: boolean;
        revokedSelf?: boolean;
        message?: string;
      }>;
      listConnectionReports: (opts?: { page?: number; pageSize?: number }) => Promise<{
        ok: boolean;
        unauthorized?: boolean;
        sessions: ConnectionReportRow[];
        pagination: PaginationMeta;
      }>;
      logout: () => Promise<{ ok: boolean }>;
      listDevices: (opts?: { page?: number; pageSize?: number; q?: string; filter?: string; group?: string }) => Promise<{
        ok: boolean;
        unauthorized?: boolean;
        devices: ManagedDevice[];
        groups: DeviceGroup[];
        pagination: PaginationMeta;
      }>;
      addDevice: (payload: {
        name: string;
        remoteId: string;
        groupId?: number | null;
        groupName?: string;
        quickPassword?: string;
        description?: string;
      }) => Promise<{ ok: boolean; unauthorized?: boolean; message: string }>;
      updateDevice: (
        id: number | string,
        payload: { name?: string; groupId?: number | null; groupName?: string; quickPassword?: string; description?: string; isFavorite?: boolean }
      ) => Promise<{ ok: boolean; unauthorized?: boolean; message: string }>;
      batchDevices: (payload: {
        action: 'delete' | 'move_group';
        ids: Array<number | string>;
        groupId?: number | null;
        groupName?: string;
      }) => Promise<{ ok: boolean; unauthorized?: boolean; affected?: number; message: string }>;
      deleteDevice: (id: number | string) => Promise<{ ok: boolean; unauthorized?: boolean; message?: string }>;
      addGroup: (name: string) => Promise<{ ok: boolean; unauthorized?: boolean; message: string }>;
      renameGroup: (id: number, name: string, oldName?: string) => Promise<{ ok: boolean; unauthorized?: boolean; message: string }>;
      deleteGroup: (id: number, name?: string) => Promise<{ ok: boolean; unauthorized?: boolean; message: string }>;
      getSettings: () => Promise<{
        autoLaunch: boolean;
        version: string;
        minimizeToTray: boolean;
        preferences: AppPreferences;
      }>;
      updateSettings: (patch: Partial<AppPreferences>) => Promise<{
        ok: boolean;
        preferences: AppPreferences;
      }>;
      setAutoLaunch: (enabled: boolean) => Promise<{ ok: boolean; autoLaunch: boolean }>;
      checkUpdate: () => Promise<{
        ok: boolean;
        currentVersion: string;
        latestVersion?: string;
        hasUpdate: boolean;
        downloadUrl?: string;
        releaseNotes?: string[];
        message: string;
      }>;
      openExternal: (url: string) => Promise<boolean>;
      quitApp: () => Promise<void>;
      captureTelemetry?: (payload: Record<string, unknown>) => Promise<boolean>;
      addBreadcrumb?: (category: string, message: string) => Promise<boolean>;
      hudGetState: () => Promise<ActiveRemoteHudState | null>;
      hudSetCollapsed: (collapsed: boolean) => Promise<boolean>;
      hudShowMain: () => Promise<boolean>;
      hudDisconnect: () => Promise<boolean>;
      phoneViewerGetState: () => Promise<PhoneViewerSessionState | null>;
      phoneViewerReconnect: () => Promise<{ ok: boolean; sessionTicket?: string; error?: string }>;
      phoneViewerClose: () => Promise<boolean>;
      onPhoneViewerState?: (cb: (state: PhoneViewerSessionState) => void) => () => void;
      onHudState?: (cb: (state: ActiveRemoteHudState) => void) => () => void;
      onPasswordRotated?: (cb: (nextPwd: string) => void) => () => void;
      onAppToast?: (cb: (msg: string) => void) => () => void;
    };
  }
}
