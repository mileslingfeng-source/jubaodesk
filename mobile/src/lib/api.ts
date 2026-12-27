export const API_BASE = 'https://desk.agentsai.top';
export const APP_VERSION = '1.9.1';

function friendlyError(status: number): string {
  if (status === 401) return '登录状态已失效或密码错误';
  if (status === 403) return '当前请求受限，请稍后重试';
  if (status === 429) return '操作过于频繁，请稍后再试';
  if (status >= 500) return '服务暂时繁忙，请稍后重试';
  return '网络连接异常，请检查网络后重试';
}

function sanitizeMessage(msg: unknown, status: number): string {
  const s = typeof msg === 'string' ? msg.trim() : '';
  if (
    !s ||
    /<\/?(?:html|head|body|title|h1|div|script)\b|<!doctype|nginx|cloudflare|\bat\s+\S+\s*\(|\.(?:mjs|js|ts):\d+|\b(?:\d{1,3}\.){3}\d{1,3}\b/i.test(
      s
    )
  ) {
    return friendlyError(status);
  }
  return s;
}

export function formatDeviceId(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return digits.replace(/(.{3})/g, '$1 ').trim();
}

export async function hashDevicePassword(remoteId: string, password: string): Promise<string> {
  const cleanId = remoteId.replace(/\D/g, '');
  const data = new TextEncoder().encode(`${cleanId}:${password.trim()}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getStoredToken(): string {
  try {
    return localStorage.getItem('jb_mobile_token') || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token: string): void {
  try {
    if (token) localStorage.setItem('jb_mobile_token', token);
    else localStorage.removeItem('jb_mobile_token');
  } catch {
    // ignore
  }
}

export async function apiRequest<T = Record<string, unknown>>(
  path: string,
  opts: { method?: string; body?: Record<string, unknown>; token?: string } = {}
): Promise<{ ok: boolean; status: number; data: T & { message?: string } }> {
  const token = opts.token !== undefined ? opts.token : getStoredToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    const raw = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok) {
      parsed.message = sanitizeMessage(parsed.message, res.status);
    }
    return { ok: res.ok, status: res.status, data: parsed as T & { message?: string } };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: {
        message: isAbort ? '网络请求超时，请检查网络后重试' : '网络连接失败，请检查移动网络或 Wi-Fi',
      } as T & { message?: string },
    };
  } finally {
    window.clearTimeout(timer);
  }
}
