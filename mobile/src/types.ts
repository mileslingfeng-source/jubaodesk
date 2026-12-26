export interface AuthUser {
  id: number;
  username: string;
  email: string;
  role: string;
  avatarColor: string;
}

export interface ManagedDevice {
  id: number;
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
  mobileReady?: boolean;
  lastSeenAt: string;
}

export interface DeviceGroup {
  id: number;
  name: string;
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

export interface RecentItem {
  id: string;
  alias: string;
  mode: 'desktop' | 'file' | 'view';
  lastConnectedAt: string;
}

export interface MobilePrefs {
  theme: 'light' | 'dark';
  haptics: boolean;
  displayQuality: 'auto' | 'best' | 'speed';
  touchMode: 'touchpad' | 'direct';
}
