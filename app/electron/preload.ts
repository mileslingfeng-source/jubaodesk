import { contextBridge, ipcRenderer } from 'electron';

const api = {
  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximize: () => ipcRenderer.invoke('win:maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  copy: (text: string) => ipcRenderer.invoke('app:copy', text),
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  readyCheck: () => ipcRenderer.invoke('app:ready-check'),
  refreshPassword: () => ipcRenderer.invoke('engine:refresh-password'),
  setQuickAccess: (enabled: boolean, fixedPassword: string) =>
    ipcRenderer.invoke('engine:set-quick-access', enabled, fixedPassword),
  connect: (payload: { id: string; mode: 'desktop' | 'file' | 'view'; password?: string; alias?: string }) =>
    ipcRenderer.invoke('engine:connect', payload),
  sendRegisterCode: (email: string) => ipcRenderer.invoke('auth:send-register-code', email),
  register: (payload: { username: string; email: string; emailCode: string; password: string }) =>
    ipcRenderer.invoke('auth:register', payload),
  login: (payload: { account: string; password: string }) => ipcRenderer.invoke('auth:login', payload),
  forgotPassword: (email: string) => ipcRenderer.invoke('auth:forgot-password', email),
  resetPassword: (payload: { email: string; code: string; newPassword: string }) =>
    ipcRenderer.invoke('auth:reset-password', payload),
  changePassword: (payload: { oldPassword: string; newPassword: string }) =>
    ipcRenderer.invoke('auth:change-password', payload),
  getMe: (opts?: { page?: number; pageSize?: number; status?: string }) => ipcRenderer.invoke('auth:me', opts),
  listAuthSessions: () => ipcRenderer.invoke('auth:sessions'),
  revokeAuthSession: (sessionId: number) => ipcRenderer.invoke('auth:revoke-session', sessionId),
  listConnectionReports: (opts?: { page?: number; pageSize?: number }) => ipcRenderer.invoke('sessions:me', opts),
  logout: () => ipcRenderer.invoke('auth:logout'),
  listDevices: (opts?: { page?: number; pageSize?: number; q?: string; filter?: string; group?: string }) =>
    ipcRenderer.invoke('devices:list', opts),
  addDevice: (payload: {
    name: string;
    remoteId: string;
    groupId?: number | null;
    groupName?: string;
    quickPassword?: string;
    description?: string;
  }) => ipcRenderer.invoke('devices:add', payload),
  updateDevice: (
    id: number | string,
    payload: { name?: string; groupId?: number | null; groupName?: string; quickPassword?: string; description?: string; isFavorite?: boolean }
  ) => ipcRenderer.invoke('devices:update', id, payload),
  batchDevices: (payload: { action: 'delete' | 'move_group'; ids: Array<number | string>; groupId?: number | null; groupName?: string }) =>
    ipcRenderer.invoke('devices:batch', payload),
  deleteDevice: (id: number | string) => ipcRenderer.invoke('devices:delete', id),
  addGroup: (name: string) => ipcRenderer.invoke('groups:add', name),
  renameGroup: (id: number, name: string, oldName?: string) => ipcRenderer.invoke('groups:rename', id, name, oldName),
  deleteGroup: (id: number, name?: string) => ipcRenderer.invoke('groups:delete', id, name),
  getSettings: () => ipcRenderer.invoke('app:get-settings'),
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('app:update-settings', patch),
  setAutoLaunch: (enabled: boolean) => ipcRenderer.invoke('app:set-auto-launch', enabled),
  checkUpdate: () => ipcRenderer.invoke('app:check-update'),
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  captureTelemetry: (payload: Record<string, unknown>) => ipcRenderer.invoke('telemetry:capture', payload),
  addBreadcrumb: (category: string, message: string) => ipcRenderer.invoke('telemetry:breadcrumb', category, message),
  hudGetState: () => ipcRenderer.invoke('hud:get-state'),
  hudSetCollapsed: (collapsed: boolean) => ipcRenderer.invoke('hud:set-collapsed', collapsed),
  hudShowMain: () => ipcRenderer.invoke('hud:show-main'),
  hudDisconnect: () => ipcRenderer.invoke('hud:disconnect'),
  phoneViewerGetState: () => ipcRenderer.invoke('phone-viewer:get-state'),
  phoneViewerReconnect: () => ipcRenderer.invoke('phone-viewer:reconnect'),
  phoneViewerClose: () => ipcRenderer.invoke('phone-viewer:close'),
  onPhoneViewerState: (cb: (state: unknown) => void) => {
    const listener = (_e: unknown, state: unknown) => cb(state);
    ipcRenderer.on('phone-viewer:state', listener);
    return () => ipcRenderer.removeListener('phone-viewer:state', listener);
  },
  onHudState: (cb: (state: unknown) => void) => {
    const listener = (_e: unknown, state: unknown) => cb(state);
    ipcRenderer.on('hud:state', listener);
    return () => ipcRenderer.removeListener('hud:state', listener);
  },
  onPasswordRotated: (cb: (nextPwd: string) => void) => {
    const listener = (_e: unknown, nextPwd: string) => cb(nextPwd);
    ipcRenderer.on('engine:password-rotated', listener);
    return () => ipcRenderer.removeListener('engine:password-rotated', listener);
  },
  onAppToast: (cb: (msg: string) => void) => {
    const listener = (_e: unknown, msg: string) => cb(msg);
    ipcRenderer.on('app:toast', listener);
    return () => ipcRenderer.removeListener('app:toast', listener);
  },
};

contextBridge.exposeInMainWorld('jubaodesk', api);
