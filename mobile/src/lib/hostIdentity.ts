import { Capacitor } from '@capacitor/core';
import { hashDevicePassword } from './api';

const STORAGE_KEY = 'jb_mobile_host_identity_v1';
const PWD_CHARS = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

export interface MobileHostIdentity {
  deviceId: string;
  hostSecret: string;
  tempPassword: string;
  fixedPassword: string;
  useFixedPassword: boolean;
}

function randomHex(len: number): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, len);
}

function randomDigits9(): string {
  const bytes = new Uint8Array(9);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const first = 5 + (bytes[0] % 5); // 5..9 to clearly separate from legacy IDs
  let rest = '';
  for (let i = 1; i < 9; i++) {
    rest += String(bytes[i] % 10);
  }
  return `${first}${rest}`;
}

export function generateRandomHostPassword(length = 8): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += PWD_CHARS[bytes[i] % PWD_CHARS.length];
  }
  return out;
}

export function saveHostIdentity(identity: MobileHostIdentity): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // ignore storage quota errors
  }
}

export function loadHostIdentity(): MobileHostIdentity {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MobileHostIdentity>;
      if (
        typeof parsed.deviceId === 'string' &&
        /^\d{9}$/.test(parsed.deviceId) &&
        typeof parsed.hostSecret === 'string' &&
        parsed.hostSecret.length >= 32
      ) {
        const normalized: MobileHostIdentity = {
          deviceId: parsed.deviceId,
          hostSecret: parsed.hostSecret,
          tempPassword:
            typeof parsed.tempPassword === 'string' && parsed.tempPassword.length >= 6
              ? parsed.tempPassword
              : generateRandomHostPassword(8),
          fixedPassword: typeof parsed.fixedPassword === 'string' ? parsed.fixedPassword : '',
          useFixedPassword: Boolean(parsed.useFixedPassword && parsed.fixedPassword && parsed.fixedPassword.length >= 6),
        };
        saveHostIdentity(normalized);
        return normalized;
      }
    }
  } catch {
    // recreate below
  }

  const created: MobileHostIdentity = {
    deviceId: randomDigits9(),
    hostSecret: randomHex(32),
    tempPassword: generateRandomHostPassword(8),
    fixedPassword: '',
    useFixedPassword: false,
  };
  saveHostIdentity(created);
  return created;
}

export function getEffectiveHostPassword(identity: MobileHostIdentity): string {
  if (identity.useFixedPassword && identity.fixedPassword.trim().length >= 6) {
    return identity.fixedPassword.trim();
  }
  return identity.tempPassword;
}

export async function getHostPasswordHash(identity: MobileHostIdentity): Promise<string> {
  return hashDevicePassword(identity.deviceId, getEffectiveHostPassword(identity));
}

export function detectMobilePlatform(): 'android' | 'ios' | 'web' {
  const cap = Capacitor.getPlatform();
  if (cap === 'android') return 'android';
  if (cap === 'ios') return 'ios';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  return 'web';
}

export function getMobileDeviceLabel(platform: 'android' | 'ios' | 'web'): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (platform === 'ios') {
    if (/ipad/i.test(ua)) return 'iPad';
    return 'iPhone';
  }
  if (platform === 'android') {
    const match = ua.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
    if (match && match[1]) {
      const model = match[1].trim();
      if (model && model.length <= 28 && !/^K$/i.test(model)) {
        return model;
      }
    }
    return 'Android 手机';
  }
  return '移动设备';
}
