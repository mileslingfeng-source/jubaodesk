import crypto from 'node:crypto';
import https from 'node:https';
import zlib from 'node:zlib';
import os from 'node:os';

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY_RE =
  /(password|passwd|pwd|secret|token|authorization|cookie|api[_-]?key|credit[_-]?card|ssn|id[_-]?card|phone|mobile|email)/i;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const PHONE_RE = /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g;

declare const __JUBAODESK_HOST__: string;
declare const __JUBAODESK_DOMAIN__: string;
declare const __BUILD_SHA__: string;

const TARGET_HOST =
  process.env.JUBAODESK_SERVER_HOST || (typeof __JUBAODESK_HOST__ !== 'undefined' ? __JUBAODESK_HOST__ : 'desk.example.com');
const TARGET_SNI =
  process.env.JUBAODESK_SERVER_DOMAIN || (typeof __JUBAODESK_DOMAIN__ !== 'undefined' ? __JUBAODESK_DOMAIN__ : 'desk.example.com');

function sanitizeString(s: string): string {
  try {
    return s
      .replace(BEARER_RE, `Bearer ${REDACTED}`)
      .replace(EMAIL_RE, REDACTED)
      .replace(PHONE_RE, REDACTED)
      .replace(/([?&](?:password|passwd|secret|token|api_key|email|phone)=)([^&#\s]+)/gi, `$1${REDACTED}`);
  } catch {
    return REDACTED;
  }
}

export function sanitizeValue(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined) return val;
  if (depth > 6) return '[MAX_DEPTH]';
  if (typeof val === 'string') return sanitizeString(val);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.slice(0, 60).map((x) => sanitizeValue(x, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? REDACTED : sanitizeValue(v, depth + 1);
    }
    return out;
  }
  return String(val);
}

function parseFrames(stack = '') {
  return stack
    .split('\n')
    .slice(1, 10)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('at '))
    .map((l) => {
      const m = l.match(/^at\s+(.*?)\s+\((.+?):(\d+):(\d+)\)$/) || l.match(/^at\s+()(.+?):(\d+):(\d+)$/);
      return m
        ? { function: m[1] || '<anonymous>', file: m[2], line: Number(m[3]), column: Number(m[4]) }
        : { function: '<unknown>', file: l.slice(3), line: 0, column: 0 };
    });
}

function fingerprintOf(type: string, stack: string, msg: string): string {
  const frames = parseFrames(stack)
    .slice(0, 3)
    .map((f) => `${f.function}@${f.file.replace(/\\/g, '/').split('/').slice(-2).join('/')}:${f.line}`)
    .join('|');
  return crypto.createHash('sha256').update(`${type}::${frames || sanitizeString(msg).slice(0, 100)}`).digest('hex').slice(0, 24);
}

class DesktopTelemetry {
  private enabled = String(process.env.TELEMETRY_ENABLED ?? 'true').toLowerCase() !== 'false';
  private version = '1.9.1';
  private buildSha = process.env.BUILD_SHA || 'desktop-1.9.1';
  private breadcrumbs: unknown[] = [];
  private queue: Record<string, unknown>[] = [];
  private fpMap = new Map<string, { count: number; suppressed: number; resetAt: number }>();
  private consecutiveFails = 0;
  private circuitOpenUntil = 0;
  private flushing = false;
  private timer: NodeJS.Timeout | null = null;
  private hooksInstalled = false;

  init(version = '1.9.1', optIn = true): void {
    this.version = version;
    const envEnabled = String(process.env.TELEMETRY_ENABLED ?? 'true').toLowerCase() !== 'false';
    this.enabled = envEnabled && Boolean(optIn);
    if (!this.hooksInstalled) {
      this.hooksInstalled = true;
      process.on('uncaughtException', (err) => {
        if (!this.enabled) return;
        this.captureException(err, { hook: 'main.uncaughtException' }, 'FATAL');
        this.flush(true).catch(() => {});
      });
      process.on('unhandledRejection', (reason) => {
        if (!this.enabled) return;
        const err = reason instanceof Error ? reason : new Error(String(reason));
        this.captureException(err, { hook: 'main.unhandledRejection' }, 'ERROR');
      });
    }
    this.setEnabled(this.enabled);
  }

  setEnabled(enabled: boolean): void {
    const envEnabled = String(process.env.TELEMETRY_ENABLED ?? 'true').toLowerCase() !== 'false';
    this.enabled = envEnabled && Boolean(enabled);
    if (this.enabled) {
      if (!this.timer) {
        this.timer = setInterval(() => {
          this.flush().catch(() => {});
        }, 5000);
        if (this.timer.unref) this.timer.unref();
      }
    } else {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.queue.length = 0;
    }
  }

  addBreadcrumb(category: string, message: string, data?: Record<string, unknown>): void {
    if (!this.enabled) return;
    try {
      this.breadcrumbs.push(
        sanitizeValue({
          timestamp: new Date().toISOString(),
          category,
          message,
          data,
        })
      );
      if (this.breadcrumbs.length > 20) this.breadcrumbs.shift();
    } catch {}
  }

  captureEvent(raw: Record<string, unknown>): void {
    if (!this.enabled) return;
    try {
      const level = String(raw.level || 'ERROR').toUpperCase();
      const errObj = (raw.error as Record<string, unknown> | undefined) || undefined;
      const errType = String(errObj?.type || level);
      const errStack = String(errObj?.stack || '');
      const msg = String(raw.message || errObj?.message || '');
      const fp = String(raw.fingerprint || fingerprintOf(errType, errStack, msg));

      // Per-fingerprint rate limit: max 10/min
      const now = Date.now();
      let bucket = this.fpMap.get(fp);
      let carrySuppressed = 0;
      if (!bucket || now >= bucket.resetAt) {
        carrySuppressed = bucket ? bucket.suppressed : 0;
        bucket = { count: 1, suppressed: 0, resetAt: now + 60_000 };
        this.fpMap.set(fp, bucket);
      } else if (bucket.count < 10) {
        bucket.count += 1;
      } else {
        bucket.suppressed += 1;
        return;
      }

      const event = sanitizeValue({
        event_id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        level,
        service: String(raw.service || 'jubaodesk-desktop'),
        version: this.version,
        git_commit_sha: this.buildSha,
        environment: 'production',
        trace_id: String(raw.trace_id || crypto.randomBytes(16).toString('hex')),
        span_id: crypto.randomBytes(8).toString('hex'),
        fingerprint: fp,
        suppressed_count: carrySuppressed,
        message: msg,
        error: errObj
          ? {
              type: errType,
              message: String(errObj.message || msg),
              frames: Array.isArray(errObj.frames) ? errObj.frames : parseFrames(errStack),
              stack: errStack,
            }
          : null,
        context: {
          platform: process.platform,
          arch: process.arch,
          os_release: os.release(),
          ...(raw.context && typeof raw.context === 'object' ? (raw.context as Record<string, unknown>) : {}),
        },
        breadcrumbs: Array.isArray(raw.breadcrumbs) ? raw.breadcrumbs : this.breadcrumbs.slice(),
      }) as Record<string, unknown>;

      if (this.queue.length >= 500) {
        const lowIdx = this.queue.findIndex((e) => e.level !== 'ERROR' && e.level !== 'FATAL');
        if (lowIdx !== -1) this.queue.splice(lowIdx, 1);
        else if (level !== 'ERROR' && level !== 'FATAL') return;
        else this.queue.shift();
      }
      this.queue.push(event);
      if (this.queue.length >= 20 || level === 'FATAL') {
        this.flush().catch(() => {});
      }
    } catch {}
  }

  captureException(err: Error, context: Record<string, unknown> = {}, level: 'ERROR' | 'FATAL' = 'ERROR'): void {
    this.captureEvent({
      level,
      message: err?.message || String(err),
      error: { type: err?.name || 'Error', message: err?.message || '', stack: err?.stack || '' },
      context,
    });
  }

  async flush(drainAll = false): Promise<void> {
    const now = Date.now();
    for (const [k, v] of this.fpMap) {
      if (now >= v.resetAt) this.fpMap.delete(k);
    }
    if (!this.enabled || this.flushing || this.queue.length === 0) return;
    if (now < this.circuitOpenUntil) return;
    this.flushing = true;
    try {
      const batch = drainAll ? this.queue.splice(0, this.queue.length) : this.queue.splice(0, 20);
      if (batch.length === 0) return;
      const ok = await this.postWithRetry(batch);
      if (ok) {
        this.consecutiveFails = 0;
      } else {
        this.consecutiveFails += 1;
        if (this.consecutiveFails >= 3) {
          this.circuitOpenUntil = Date.now() + 60_000;
          this.consecutiveFails = 0;
        }
      }
    } catch {
      this.consecutiveFails += 1;
    } finally {
      this.flushing = false;
    }
  }

  private postOnce(gz: Buffer, host: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      try {
        const req = https.request(
          {
            host,
            port: 443,
            servername: TARGET_SNI,
            path: '/api/v1/telemetry/ingest',
            method: 'POST',
            timeout: 5000,
            headers: {
              Host: TARGET_SNI,
              'Content-Type': 'application/json',
              'Content-Encoding': 'gzip',
              'Content-Length': gz.length,
              'User-Agent': `JubaoDesk-Desktop/${this.version}`,
            },
          },
          (res) => {
            res.resume();
            resolve((res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300);
          }
        );
        req.on('error', () => resolve(false));
        req.on('timeout', () => {
          req.destroy();
          resolve(false);
        });
        req.write(gz);
        req.end();
      } catch {
        resolve(false);
      }
    });
  }

  private async postWithRetry(batch: Record<string, unknown>[]): Promise<boolean> {
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ events: batch }), 'utf8'));
    for (let attempt = 0; attempt < 3; attempt++) {
      // Domain HTTPS first (Cloudflare / proxy / TUN friendly), direct-IP SNI fallback only on failure
      let ok = await this.postOnce(gz, TARGET_SNI);
      if (!ok && TARGET_HOST && TARGET_HOST !== TARGET_SNI) {
        ok = await this.postOnce(gz, TARGET_HOST);
      }
      if (ok) return true;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
    }
    return false;
  }
}

export const desktopTelemetry = new DesktopTelemetry();
