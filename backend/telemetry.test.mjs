import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  REDACTED,
  sanitizePayload,
  BreadcrumbBuffer,
  EventRingBuffer,
  FingerprintRateLimiter,
  TelemetryClient,
} from './telemetry-core.mjs';
import {
  initTelemetrySchema,
  ingestTelemetryEvents,
  getTopAiIssues,
  getAiIssueContext,
  getAiTrace,
} from './telemetry-db.mjs';

test('PII Sanitization: redacts all sensitive keys and inline tokens while preserving structure', () => {
  const raw = {
    username: 'alice',
    password: 'MySecretPassword123',
    nested: {
      token: 'eyJhbGciOiJIUzI1NiJ9.xxx.yyy',
      Authorization: 'Bearer super-secret-jwt',
      api_key: 'ams_123456',
      cookie: 'session=abcdef',
      email: 'alice@example.com',
      phone: '13800138000',
      id_card: '110101199001011234',
      safeField: 'keep-me',
    },
    url: 'https://desk.example.com/api?token=abc123&page=1',
    note: 'Contact alice@example.com with Bearer xyz789',
  };

  const clean = sanitizePayload(raw);
  assert.equal(clean.username, 'alice');
  assert.equal(clean.password, REDACTED);
  assert.equal(clean.nested.token, REDACTED);
  assert.equal(clean.nested.Authorization, REDACTED);
  assert.equal(clean.nested.api_key, REDACTED);
  assert.equal(clean.nested.cookie, REDACTED);
  assert.equal(clean.nested.email, REDACTED);
  assert.equal(clean.nested.phone, REDACTED);
  assert.equal(clean.nested.id_card, REDACTED);
  assert.equal(clean.nested.safeField, 'keep-me');
  assert.ok(clean.url.includes(`token=${REDACTED}`));
  assert.ok(!clean.note.includes('alice@example.com'));
  assert.ok(!clean.note.includes('xyz789'));
});

test('BreadcrumbBuffer: strictly enforces FIFO eviction when exceeding max length (20)', () => {
  const buf = new BreadcrumbBuffer(20);
  for (let i = 1; i <= 25; i++) {
    buf.add({ category: 'ui', message: `step-${i}`, data: { password: 'hidden', idx: i } });
  }
  const snap = buf.snapshot();
  assert.equal(snap.length, 20);
  assert.equal(snap[0].message, 'step-6');
  assert.equal(snap[19].message, 'step-25');
  assert.equal(snap[0].data.password, REDACTED);
});

test('EventRingBuffer: evicts oldest INFO/WARN first and preserves ERROR/FATAL on overflow', () => {
  const ring = new EventRingBuffer(5);
  ring.push({ level: 'ERROR', message: 'err-1' });
  ring.push({ level: 'INFO', message: 'info-1' });
  ring.push({ level: 'WARN', message: 'warn-1' });
  ring.push({ level: 'ERROR', message: 'err-2' });
  ring.push({ level: 'INFO', message: 'info-2' });
  // Overflow with ERROR should evict info-1, keeping err-1 and err-2
  ring.push({ level: 'ERROR', message: 'err-3' });
  const all = ring.drainAll();
  assert.equal(all.length, 5);
  assert.ok(all.some((e) => e.message === 'err-1'));
  assert.ok(all.some((e) => e.message === 'err-2'));
  assert.ok(all.some((e) => e.message === 'err-3'));
  assert.ok(!all.some((e) => e.message === 'info-1'));
});

test('FingerprintRateLimiter: caps same fingerprint at 10/min and accumulates suppressed count', () => {
  const rl = new FingerprintRateLimiter(10, 60_000);
  let allowed = 0;
  for (let i = 0; i < 15; i++) {
    if (rl.check('fp-abc', 1000).allow) allowed += 1;
  }
  assert.equal(allowed, 10);
  // Next window carries over 5 suppressed occurrences
  const next = rl.check('fp-abc', 62_000);
  assert.equal(next.allow, true);
  assert.equal(next.carryOverSuppressed, 5);
});

test('Resilience: transport 500/failure never throws and triggers 60s circuit breaker after 3 failed flushes', async () => {
  let attempts = 0;
  const client = new TelemetryClient({
    enabled: true,
    service: 'test-svc',
    flushIntervalMs: 0,
    maxRetries: 2,
    retryBaseMs: 5,
    circuitOpenMs: 60_000,
    transport: async () => {
      attempts += 1;
      throw new Error('HTTP 500 simulated upstream outage');
    },
  });

  // Business logic stays 100% unaffected
  for (let i = 0; i < 3; i++) {
    client.captureException(new Error(`boom-${i}`), { token: 'top-secret' });
    const res = await client.flush(true);
    assert.equal(res.failed, true);
  }
  assert.equal(client.breaker.isOpen(), true);
  const prevAttempts = attempts;
  client.captureException(new Error('during-open-circuit'));
  const skipped = await client.flush(true);
  assert.equal(skipped.circuitOpen, true);
  assert.equal(attempts, prevAttempts);
  client.destroy();
});

test('SQLite AI Query APIs: aggregates fingerprint impact_score, returns context & distributed trace', () => {
  const db = new DatabaseSync(':memory:');
  initTelemetrySchema(db);

  const traceId = 'abcdef1234567890abcdef1234567890';
  const res = ingestTelemetryEvents(db, [
    {
      level: 'ERROR',
      service: 'jubaodesk-desktop',
      version: '1.4.0',
      git_commit_sha: 'sha-test-001',
      trace_id: traceId,
      message: 'Connection timeout',
      error: { type: 'TimeoutError', message: 'Connection timeout', frames: [{ function: 'connect', file: 'engine.ts', line: 42 }] },
      user: { id: 'u1' },
      context: { password: 'leak-attempt' },
      breadcrumbs: [{ category: 'ui', message: 'Clicked Connect' }],
    },
    {
      level: 'ERROR',
      service: 'jubaodesk-desktop',
      version: '1.4.0',
      git_commit_sha: 'sha-test-001',
      trace_id: traceId,
      message: 'Connection timeout',
      error: { type: 'TimeoutError', message: 'Connection timeout', frames: [{ function: 'connect', file: 'engine.ts', line: 42 }] },
      user: { id: 'u2' },
    },
  ]);

  assert.equal(res.accepted, 2);
  const top = getTopAiIssues(db, 10);
  assert.equal(top.length, 1);
  assert.equal(top[0].occurrences, 2);
  assert.equal(top[0].affected_users_count, 2);
  assert.equal(top[0].impact_score, 22); // 2 * 10 + 2

  const ctx = getAiIssueContext(db, top[0].fingerprint);
  assert.equal(ctx.git_commit_sha, 'sha-test-001');
  assert.equal(ctx.latest_sample.context?.password, undefined);

  const trace = getAiTrace(db, traceId);
  assert.equal(trace.length, 2);
  assert.equal(trace[0].context.password, REDACTED);
  assert.equal(trace[0].breadcrumbs[0].message, 'Clicked Connect');
});
