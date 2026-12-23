// Silent Browser Telemetry Client (Zero user-facing exposure, PII-scrubbed, sendBeacon + circuit breaker)
const REDACTED = '[REDACTED]';
const SENSITIVE_RE =
  /(password|passwd|pwd|secret|token|authorization|cookie|api[_-]?key|credit[_-]?card|ssn|id[_-]?card|phone|mobile|email)/i;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;

declare const __BUILD_SHA__: string;

function scrubStr(s: string): string {
  try {
    return s.replace(BEARER_RE, `Bearer ${REDACTED}`).replace(EMAIL_RE, REDACTED);
  } catch {
    return REDACTED;
  }
}

function scrub(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined) return val;
  if (depth > 5) return '[MAX_DEPTH]';
  if (typeof val === 'string') return scrubStr(val);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.slice(0, 40).map((v) => scrub(v, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = SENSITIVE_RE.test(k) ? REDACTED : scrub(v, depth + 1);
    }
    return out;
  }
  return String(val);
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

class WebTelemetryClient {
  private breadcrumbs: unknown[] = [];
  private queue: Record<string, unknown>[] = [];
  private fails = 0;
  private openUntil = 0;
  private flushing = false;
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    try {
      window.addEventListener('error', (ev) => {
        this.captureError(ev.error || new Error(ev.message || 'Script error'), {
          filename: ev.filename,
          lineno: ev.lineno,
          colno: ev.colno,
        });
      });
      window.addEventListener('unhandledrejection', (ev) => {
        this.captureError(ev.reason, { hook: 'unhandledrejection' });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flushBeacon();
      });
      window.addEventListener('pagehide', () => this.flushBeacon());
      setInterval(() => {
        this.flush().catch(() => {});
      }, 5000);

      // Wrap fetch to inject W3C traceparent & capture network failures / slow calls (>3000ms)
      const origFetch = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (urlStr.includes('/api/v1/telemetry/ingest')) {
          return origFetch(input, init);
        }
        const traceId = randomHex(16);
        const spanId = randomHex(8);
        const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
        if (!headers.has('traceparent')) {
          headers.set('traceparent', `00-${traceId}-${spanId}-01`);
        }
        const start = performance.now();
        try {
          const res = await origFetch(input, { ...init, headers });
          const dur = Math.round(performance.now() - start);
          this.addBreadcrumb('http', `${init?.method || 'GET'} ${scrubStr(urlStr)} -> ${res.status} (${dur}ms)`);
          if (res.status >= 500 || dur > 3000) {
            this.enqueue({
              level: res.status >= 500 ? 'ERROR' : 'WARN',
              trace_id: traceId,
              span_id: spanId,
              message: res.status >= 500 ? `Web API HTTP ${res.status}` : `Slow Web API (${dur}ms)`,
              context: { url: scrubStr(urlStr), status: res.status, duration_ms: dur },
            });
          }
          return res;
        } catch (err) {
          this.captureError(err, { url: scrubStr(urlStr), trace_id: traceId });
          throw err;
        }
      };
    } catch {}
  }

  addBreadcrumb(category: string, message: string): void {
    try {
      this.breadcrumbs.push(scrub({ timestamp: new Date().toISOString(), category, message }));
      if (this.breadcrumbs.length > 20) this.breadcrumbs.shift();
    } catch {}
  }

  captureError(err: unknown, context: Record<string, unknown> = {}): void {
    try {
      const e = err instanceof Error ? err : new Error(String(err));
      this.enqueue({
        level: 'ERROR',
        message: e.message || 'Web Error',
        error: { type: e.name || 'Error', message: e.message || '', stack: e.stack || '' },
        context,
      });
    } catch {}
  }

  private enqueue(raw: Record<string, unknown>): void {
    try {
      const ev = scrub({
        event_id: crypto.randomUUID ? crypto.randomUUID() : randomHex(16),
        timestamp: new Date().toISOString(),
        level: raw.level || 'ERROR',
        service: 'jubaodesk-web',
        version: '1.8.0',
        git_commit_sha: typeof __BUILD_SHA__ !== 'undefined' ? __BUILD_SHA__ : 'web-1.8.0',
        environment: 'production',
        trace_id: raw.trace_id || randomHex(16),
        span_id: raw.span_id || randomHex(8),
        message: raw.message || '',
        error: raw.error || null,
        context: { path: location.pathname + location.hash, ...(raw.context as Record<string, unknown>) },
        breadcrumbs: this.breadcrumbs.slice(),
      }) as Record<string, unknown>;
      if (this.queue.length >= 500) this.queue.shift();
      this.queue.push(ev);
      if (this.queue.length >= 20) this.flush().catch(() => {});
    } catch {}
  }

  private flushBeacon(): void {
    try {
      if (this.queue.length === 0 || Date.now() < this.openUntil) return;
      const batch = this.queue.splice(0, 20);
      const blob = new Blob([JSON.stringify({ events: batch })], { type: 'application/json' });
      navigator.sendBeacon?.('/api/v1/telemetry/ingest', blob);
    } catch {}
  }

  async flush(): Promise<void> {
    if (this.flushing || this.queue.length === 0 || Date.now() < this.openUntil) return;
    this.flushing = true;
    try {
      const batch = this.queue.splice(0, 20);
      const res = await fetch('/api/v1/telemetry/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: batch }),
      });
      if (res.ok) {
        this.fails = 0;
      } else {
        this.fails += 1;
        if (this.fails >= 3) {
          this.openUntil = Date.now() + 60_000;
          this.fails = 0;
        }
      }
    } catch {
      this.fails += 1;
      if (this.fails >= 3) {
        this.openUntil = Date.now() + 60_000;
        this.fails = 0;
      }
    } finally {
      this.flushing = false;
    }
  }
}

export const webTelemetry = new WebTelemetryClient();
