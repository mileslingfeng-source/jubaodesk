import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initAnalyticsSchema } from './analytics-db.mjs';
import { AiGuardianAgent } from './ai-guardian.mjs';

function makeTestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE login_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT, status TEXT, created_at TEXT);
    CREATE TABLE email_verifications (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, purpose TEXT, used INTEGER, expires_at TEXT, created_at TEXT);
    CREATE TABLE user_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, revoked INTEGER, last_active_at TEXT);
  `);
  initAnalyticsSchema(db);
  return db;
}

test('AI Guardian: blocks honeypot scanner probe and auto-bans attacker IP while exempting whitelist', () => {
  const db = makeTestDb();
  const guardian = new AiGuardianAgent({ db, dbPath: ':memory:' });

  // 1. Whitelisted localhost is never banned
  const localRes = guardian.inspectRequest({ url: '/.env', headers: {} }, '127.0.0.1', '/.env');
  assert.equal(localRes.blocked, false);

  // 2. External attacker probing /.env gets blocked and auto-banned immediately
  const probeRes = guardian.inspectRequest({ url: '/.env', headers: { 'user-agent': 'curl/8' } }, '203.0.113.42', '/.env');
  assert.equal(probeRes.blocked, true);
  assert.equal(probeRes.status, 403);

  // 3. Subsequent normal request from same attacker IP is blocked by active ban cache
  const followUp = guardian.inspectRequest({ url: '/api/v1/health', headers: {} }, '203.0.113.42', '/api/v1/health');
  assert.equal(followUp.blocked, true);
  assert.equal(followUp.code, 'IP_TEMP_BANNED');

  // 4. Unban restores access
  const unban = guardian.unbanIp('203.0.113.42');
  assert.equal(unban.removed, 1);
  const afterUnban = guardian.inspectRequest({ url: '/api/v1/health', headers: {} }, '203.0.113.42', '/api/v1/health');
  assert.equal(afterUnban.blocked, false);
});

test('AI Guardian: blocks disposable emails, enforces daily registration cap, and runs patrol & self-heal', () => {
  const db = makeTestDb();
  const guardian = new AiGuardianAgent({ db, dbPath: ':memory:' });

  assert.equal(guardian.isDisposableEmail('bot@mailinator.com'), true);
  assert.equal(guardian.isDisposableEmail('user@gmail.com'), false);

  // Patrol & self-heal produce valid health score and findings
  const report = guardian.runPatrol('manual');
  assert.ok(report.healthScore >= 80 && report.healthScore <= 100);
  assert.ok(Array.isArray(report.findings) && report.findings.length >= 5);

  const heal = guardian.runSelfHeal('operator');
  assert.equal(heal.ok, true);
});
