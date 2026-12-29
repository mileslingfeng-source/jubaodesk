import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const REDACTED = '[REDACTED]';

const SENSITIVE_KEY_SET = new Set([
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'authorization',
  'cookie',
  'set-cookie',
  'api_key',
  'apikey',
  'x-api-key',
  'x-ai-read-key',
  'credit_card',
  'creditcard',
  'ssn',
  'id_card',
  'idcard',
  'phone',
  'mobile',
  'email',
  'quickpassword',
  'fixedpassword',
  'temppassword',
  'oldpassword',
  'newpassword',
  'hostsecret',
  'host_secret',
  'ticket',
]);

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|hostsecret|ticket|token|authorization|cookie|api[_-]?key|credit[_-]?card|ssn|id[_-]?card|phone|email)/i;

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const PHONE_RE = /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g;
const CARD_RE = /(?<!\d)(?:\d[ -]*?){13,19}(?!\d)/g;

export function sanitizeString(str) {
  if (typeof str !== 'string') return str;
  try {
    let out = str
      .replace(BEARER_RE, `Bearer ${REDACTED}`)
      .replace(EMAIL_RE, REDACTED)
      .replace(PHONE_RE, REDACTED);
    // Redact sensitive query params inside URLs
    out = out.replace(
      /([?&](?:password|passwd|secret|hostsecret|ticket|token|api_key|apikey|email|phone)=)([^&#\s]+)/gi,
      `$1${REDACTED}`
    );
    return out;
  } catch {
    return REDACTED;
  }
}

export function sanitizePayload(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (depth > 8) return '[MAX_DEPTH]';
  if (typeof value === 'string') return sanitizeString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      type: value.name || 'Error',
      message: sanitizeString(value.message || ''),
      stack: sanitizeString(value.stack || ''),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizePayload(item, depth + 1, seen));
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      const lower = String(k).toLowerCase();
      if (SENSITIVE_KEY_SET.has(lower) || SENSITIVE_KEY_PATTERN.test(lower)) {
        clean[k] = REDACTED;
      } else {
        clean[k] = sanitizePayload(v, depth + 1, seen);
      }
    }
    return clean;
  }
  return String(value);
}

export function parseStackFrames(stackStr, maxFrames = 12) {
  if (!stackStr || typeof stackStr !== 'string') return [];
  const lines = stackStr.split('\n').slice(1);
  const frames = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('at ')) continue;
    const m =
      line.match(/^at\s+(.*?)\s+\((.+?):(\d+):(\d+)\)$/) ||
      line.match(/^at\s+()(.+?):(\d+):(\d+)$/);
    if (m) {
      frames.push({
        function: m[1] || '<anonymous>',
        file: m[2],
        line: Number(m[3]),
        column: Number(m[4]),
      });
    } else {
      frames.push({ function: '<unknown>', file: line.slice(3), line: 0, column: 0 });
    }
    if (frames.length >= maxFrames) break;
  }
  return frames;
}

export function computeFingerprint(errorType, framesOrStack, fallbackMessage = '') {
  const frames = Array.isArray(framesOrStack) ? framesOrStack : parseStackFrames(framesOrStack, 3);
  const top3 = frames
    .slice(0, 3)
    .map((f) => `${f.function || ''}@${String(f.file || '').replace(/\\/g, '/').split('/').slice(-2).join('/')}:${f.line || 0}`)
    .join('|');
  const seed = `${errorType || 'Error'}::${top3 || sanitizeString(String(fallbackMessage)).slice(0, 120)}`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24);
}

export function createTraceId() {
  return crypto.randomBytes(16).toString('hex');
}

export function createSpanId() {
  return crypto.randomBytes(8).toString('hex');
}

export function parseTraceparent(header) {
  if (!header || typeof header !== 'string') return null;
  const m = header.trim().match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i);
  if (!m) return null;
  return { traceId: m[1].toLowerCase(), parentSpanId: m[2].toLowerCase(), flags: m[3].toLowerCase() };
}

export function formatTraceparent(traceId, spanId) {
  return `00-${traceId}-${spanId}-01`;
}

/** Fixed-capacity FIFO Breadcrumbs Ring Buffer (default 20) */
export class BreadcrumbBuffer {
  constructor(maxSize = 20) {
    this.maxSize = maxSize;
    this.items = [];
  }

  add(entry) {
    try {
      const clean = sanitizePayload({
        timestamp: new Date().toISOString(),
        category: entry?.category || 'system',
        message: entry?.message || '',
        level: entry?.level || 'INFO',
        data: entry?.data || undefined,
      });
      this.items.push(clean);
      if (this.items.length > this.maxSize) {
        this.items.shift();
      }
    } catch {
      // never throw
    }
  }

  snapshot() {
    return this.items.slice();
  }

  clear() {
    this.items = [];
  }
}

const HIGH_PRIORITY_LEVELS = new Set(['ERROR', 'FATAL']);

/** Fixed-capacity Event Ring Buffer (default 500): evicts oldest INFO/WARN first, protects ERROR/FATAL */
export class EventRingBuffer {
  constructor(maxSize = 500) {
    this.maxSize = maxSize;
    this.queue = [];
    this.droppedCount = 0;
  }

  push(event) {
    if (this.queue.length >= this.maxSize) {
      const lowIdx = this.queue.findIndex((e) => !HIGH_PRIORITY_LEVELS.has(String(e.level || 'INFO').toUpperCase()));
      if (lowIdx !== -1) {
        this.queue.splice(lowIdx, 1);
      } else if (!HIGH_PRIORITY_LEVELS.has(String(event.level || 'INFO').toUpperCase())) {
        this.droppedCount += 1;
        return false;
      } else {
        this.queue.shift();
      }
      this.droppedCount += 1;
    }
    this.queue.push(event);
    return true;
  }

  drain(maxItems = 20) {
    return this.queue.splice(0, maxItems);
  }

  drainAll() {
    return this.queue.splice(0, this.queue.length);
  }

  size() {
    return this.queue.length;
  }
}

/** Per-fingerprint rate limiter: max 10 detailed events / minute + suppressed count accumulation */
export class FingerprintRateLimiter {
  constructor(maxPerMinute = 10, windowMs = 60_000, maxBuckets = 5000) {
    this.maxPerMinute = maxPerMinute;
    this.windowMs = windowMs;
    this.maxBuckets = maxBuckets;
    this.buckets = new Map();
  }

  _prune(now) {
    for (const [k, v] of this.buckets) {
      if (now >= v.resetAt) this.buckets.delete(k);
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  check(fingerprint, now = Date.now()) {
    let b = this.buckets.get(fingerprint);
    if (!b || now >= b.resetAt) {
      if (!b && this.buckets.size >= this.maxBuckets) {
        this._prune(now);
      }
      const prevSuppressed = b ? b.suppressed : 0;
      b = { count: 0, suppressed: 0, resetAt: now + this.windowMs };
      this.buckets.set(fingerprint, b);
      b.count += 1;
      return { allow: true, carryOverSuppressed: prevSuppressed };
    }
    if (b.count < this.maxPerMinute) {
      b.count += 1;
      return { allow: true, carryOverSuppressed: 0 };
    }
    b.suppressed += 1;
    return { allow: false, suppressed: b.suppressed };
  }
}

/** Exponential backoff + 60s Circuit Breaker */
export class CircuitBreaker {
  constructor(failureThreshold = 3, openDurationMs = 60_000) {
    this.failureThreshold = failureThreshold;
    this.openDurationMs = openDurationMs;
    this.consecutiveFailures = 0;
    this.openUntil = 0;
  }

  canAttempt(now = Date.now()) {
    return now >= this.openUntil;
  }

  recordSuccess() {
    this.consecutiveFailures = 0;
    this.openUntil = 0;
  }

  recordFailure(now = Date.now()) {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.openUntil = now + this.openDurationMs;
      this.consecutiveFailures = 0;
    }
  }

  isOpen(now = Date.now()) {
    return now < this.openUntil;
  }
}

/** Unified Production TelemetryClient (Zero-Intrusiveness, Async Batch + Gzip + Retry + Circuit Breaker) */
export class TelemetryClient {
  constructor(options = {}) {
    this.enabled =
      options.enabled !== undefined
        ? Boolean(options.enabled)
        : String(process.env.TELEMETRY_ENABLED ?? 'true').toLowerCase() !== 'false';
    this.endpoint = options.endpoint ?? process.env.TELEMETRY_ENDPOINT ?? '';
    this.service = options.service || 'jubaodesk-backend';
    this.version = options.version || '1.9.2';
    this.buildSha = options.buildSha || process.env.BUILD_SHA || 'local-1.9.2';
    this.environment = options.environment || process.env.NODE_ENV || 'production';
    this.sampleRate = Number(options.sampleRate ?? process.env.TELEMETRY_SAMPLE_RATE ?? 0.05);
    this.batchSize = Number(options.batchSize || 20);
    this.flushIntervalMs = Number(options.flushIntervalMs || 5000);
    this.maxRetries = Number(options.maxRetries ?? 3);
    this.retryBaseMs = Number(options.retryBaseMs ?? 250);
    this.transport = options.transport || null; // optional custom async (events) => boolean
    this.localSink = options.localSink || null; // optional direct DB sink on backend

    this.breadcrumbs = new BreadcrumbBuffer(options.maxBreadcrumbs || 20);
    this.buffer = new EventRingBuffer(options.maxBufferSize || 500);
    this.rateLimiter = new FingerprintRateLimiter(options.maxPerFingerprintPerMin || 10);
    this.breaker = new CircuitBreaker(3, options.circuitOpenMs || 60_000);
    this.flushing = false;
    this.timer = null;

    if (this.enabled && this.flushIntervalMs > 0) {
      this.timer = setInterval(() => {
        this.flush().catch(() => {});
      }, this.flushIntervalMs);
      if (this.timer.unref) this.timer.unref();
    }
  }

  addBreadcrumb(category, message, data, level = 'INFO') {
    if (!this.enabled) return;
    this.breadcrumbs.add({ category, message, data, level });
  }

  captureEvent(input) {
    if (!this.enabled) return null;
    try {
      const level = String(input?.level || 'INFO').toUpperCase();
      const isErr = HIGH_PRIORITY_LEVELS.has(level);

      // Adaptive sampling for INFO/WARN
      if (!isErr && Math.random() > this.sampleRate) {
        return null;
      }

      const rawError = input?.error;
      const errObj =
        rawError instanceof Error
          ? {
              type: rawError.name || 'Error',
              message: sanitizeString(rawError.message || ''),
              frames: parseStackFrames(rawError.stack || ''),
              stack: sanitizeString(rawError.stack || ''),
            }
          : rawError
            ? {
                type: String(rawError.type || rawError.name || 'Error'),
                message: sanitizeString(String(rawError.message || '')),
                frames: Array.isArray(rawError.frames)
                  ? rawError.frames
                  : parseStackFrames(String(rawError.stack || '')),
                stack: sanitizeString(String(rawError.stack || '')),
              }
            : null;

      const fingerprint =
        input?.fingerprint ||
        (errObj
          ? computeFingerprint(errObj.type, errObj.frames, errObj.message)
          : computeFingerprint(level, [], input?.message || 'event'));

      const rl = this.rateLimiter.check(fingerprint);
      if (!rl.allow) {
        return null;
      }

      const event = sanitizePayload({
        event_id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        level,
        service: this.service,
        version: this.version,
        git_commit_sha: this.buildSha,
        environment: this.environment,
        trace_id: input?.trace_id || createTraceId(),
        span_id: input?.span_id || createSpanId(),
        fingerprint,
        suppressed_count: rl.carryOverSuppressed || 0,
        message: input?.message || errObj?.message || '',
        error: errObj,
        context: input?.context || {},
        user: input?.user ? { id: String(input.user.id || ''), role: String(input.user.role || 'user') } : undefined,
        breadcrumbs: input?.breadcrumbs || this.breadcrumbs.snapshot(),
      });

      this.buffer.push(event);
      if (this.buffer.size() >= this.batchSize || level === 'FATAL') {
        this.flush().catch(() => {});
      }
      return event;
    } catch {
      return null;
    }
  }

  captureException(err, context = {}, extra = {}) {
    return this.captureEvent({
      level: extra.level || 'ERROR',
      error: err,
      message: extra.message || (err instanceof Error ? err.message : String(err)),
      trace_id: extra.trace_id,
      span_id: extra.span_id,
      user: extra.user,
      context,
    });
  }

  async flush(drainAll = false) {
    if (!this.enabled || this.flushing || this.buffer.size() === 0) return { sent: 0 };
    if (!this.breaker.canAttempt()) return { sent: 0, circuitOpen: true };

    this.flushing = true;
    try {
      const batch = drainAll ? this.buffer.drainAll() : this.buffer.drain(this.batchSize);
      if (batch.length === 0) return { sent: 0 };

      if (this.localSink) {
        await this.localSink(batch);
        this.breaker.recordSuccess();
        return { sent: batch.length };
      }

      const ok = await this._sendWithRetry(batch);
      if (ok) {
        this.breaker.recordSuccess();
        return { sent: batch.length };
      }
      this.breaker.recordFailure();
      return { sent: 0, failed: true };
    } catch {
      this.breaker.recordFailure();
      return { sent: 0, failed: true };
    } finally {
      this.flushing = false;
    }
  }

  async _sendWithRetry(batch) {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        if (this.transport) {
          const ok = await this.transport(batch);
          if (ok) return true;
        } else if (this.endpoint) {
          const compressed = zlib.gzipSync(Buffer.from(JSON.stringify({ events: batch }), 'utf8'));
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 5000);
          const res = await fetch(this.endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Encoding': 'gzip',
              'User-Agent': `JubaoDesk-Telemetry/${this.version}`,
            },
            body: compressed,
            signal: ctrl.signal,
          });
          clearTimeout(t);
          if (res.ok) return true;
        } else {
          return true;
        }
      } catch {
        // retry with exponential backoff
      }
      if (attempt < this.maxRetries - 1) {
        await new Promise((r) => setTimeout(r, this.retryBaseMs * Math.pow(2, attempt)));
      }
    }
    return false;
  }

  destroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
