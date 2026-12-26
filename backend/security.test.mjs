import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jubaodesk-sec-test-'));
process.env.JUBAODESK_DB_PATH = path.join(tmpDir, 'test.db');
process.env.TELEMETRY_ENABLED = 'false';

const { db, hashPassword, hashOtp, signToken } = await import('./db.mjs');
const { server, getClientIp, guardian } = await import('./server.mjs');
const { extractLocalCodeSnippet, ingestTelemetryEvents } = await import('./telemetry-db.mjs');
const { sanitizePayload, sanitizeString, FingerprintRateLimiter, REDACTED } = await import('./telemetry-core.mjs');
const { issueMobileSessionTicket } = await import('./ws-relay.mjs');

let baseUrl = '';
let port = 0;

function createUserAndToken({ username, email, role = 'user', password = 'Password123!' }) {
  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();
  const ins = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, salt, role, status, token_version, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', 1, ?)`
    )
    .run(username, email, hash, salt, role, now);
  const uid = Number(ins.lastInsertRowid);
  const jti = crypto.randomUUID();
  db.prepare(
    `INSERT INTO user_sessions (user_id, jti, device_id, device_name, os_info, ip, country, city, revoked, last_active_at, created_at)
     VALUES (?, ?, '999000111', 'TestPC', 'Windows', '127.0.0.1', '本地', '', 0, ?, ?)`
  ).run(uid, jti, now, now);
  const token = signToken({ uid, role, tv: 1, jti });
  return { uid, jti, token };
}

async function api(p, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { 'User-Agent': 'JubaoDesk-Desktop/1.8.3', ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    if (typeof body === 'string' || Buffer.isBuffer(body)) {
      payload = body;
    } else {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(`${baseUrl}${p}`, { method, headers: reqHeaders, body: payload });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function wsConnectAndReadFirstMessage(wsPath) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port }, () => {
      const key = crypto.randomBytes(16).toString('base64');
      sock.write(
        `GET ${wsPath} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
      );
    });
    let buf = Buffer.alloc(0);
    let upgraded = false;
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error('WS timeout'));
    }, 3000);

    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const head = buf.subarray(0, idx).toString('utf8');
        if (!head.startsWith('HTTP/1.1 101')) {
          clearTimeout(timer);
          sock.destroy();
          return resolve({ statusLine: head.split('\r\n')[0], message: null, socket: null });
        }
        upgraded = true;
        buf = buf.subarray(idx + 4);
      }
      if (upgraded && buf.length >= 2) {
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        }
        if (buf.length < offset + len) return;
        const payload = buf.subarray(offset, offset + len).toString('utf8');
        clearTimeout(timer);
        resolve({ statusLine: 'HTTP/1.1 101 Switching Protocols', message: JSON.parse(payload), socket: sock });
      }
    });
    sock.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

before(async () => {
  guardian.stop();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  guardian.stop();
  await new Promise((resolve) => server.close(resolve));
  try {
    db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('P0-1: Telemetry LFI blocks non-backend service, path traversal, non-js extensions, and sanitizes snippets', () => {
  const pkgJsonPath = path.resolve(import.meta.dirname, '..', 'package.json');
  const backendPkgJson = path.resolve(import.meta.dirname, 'package.json');
  const backendMjs = path.resolve(import.meta.dirname, 'db.mjs');

  assert.equal(extractLocalCodeSnippet(pkgJsonPath, 1), null, 'outside backend/ must be blocked');
  assert.equal(extractLocalCodeSnippet(backendPkgJson, 1), null, '.json inside backend/ must be blocked');
  assert.equal(extractLocalCodeSnippet(path.resolve(import.meta.dirname, '..', '.env'), 1), null);

  const validSnippet = extractLocalCodeSnippet(backendMjs, 1);
  assert.ok(validSnippet && validSnippet.includes('1 |'), 'valid .mjs inside backend/ should return snippet');

  // Non-backend service must NEVER enrich code_snippet even for backend .mjs path
  const evId = crypto.randomUUID();
  ingestTelemetryEvents(db, [
    {
      event_id: evId,
      level: 'ERROR',
      service: 'jubaodesk-desktop',
      message: 'Desktop error',
      error: {
        type: 'Error',
        message: 'Desktop error',
        frames: [{ function: 'f', file: backendMjs, line: 2 }],
      },
    },
  ]);
  const stored = db.prepare('SELECT payload_json FROM telemetry_events WHERE event_id = ?').get(evId);
  const parsed = JSON.parse(stored.payload_json);
  assert.equal(parsed.error.frames[0].code_snippet, undefined, 'desktop service must not read server files');

  // Sanitization must redact hostSecret and ticket in objects and URLs
  const cleanObj = sanitizePayload({ hostSecret: 'super-secret-1234', ticket: 'tok-999', ok: 'yes' });
  assert.equal(cleanObj.hostSecret, REDACTED);
  assert.equal(cleanObj.ticket, REDACTED);
  const cleanUrl = sanitizeString('wss://desk.agentsai.top/ws/mobile?hostSecret=abc123&ticket=xyz789');
  assert.ok(!cleanUrl.includes('abc123') && !cleanUrl.includes('xyz789'));

  // FingerprintRateLimiter enforces maxBuckets bound
  const limiter = new FingerprintRateLimiter(5, 60_000, 3);
  limiter.check('fp1', 1000);
  limiter.check('fp2', 1000);
  limiter.check('fp3', 1000);
  limiter.check('fp4', 1000);
  assert.ok(limiter.buckets.size <= 3);
});

test('P0-2: getClientIp only trusts proxy headers from loopback and gates cf-connecting-ip behind TRUST_CF_HEADER', () => {
  const prev = process.env.TRUST_CF_HEADER;
  try {
    process.env.TRUST_CF_HEADER = 'false';
    // Non-loopback client spoofing headers must be ignored
    assert.equal(
      getClientIp({
        socket: { remoteAddress: '203.0.113.9' },
        headers: { 'x-real-ip': '1.2.3.4', 'cf-connecting-ip': '5.6.7.8' },
      }),
      '203.0.113.9'
    );
    // Loopback trusts x-real-ip, ignores cf-connecting-ip when TRUST_CF_HEADER !== 'true'
    assert.equal(
      getClientIp({
        socket: { remoteAddress: '::ffff:127.0.0.1' },
        headers: { 'cf-connecting-ip': '5.6.7.8' },
      }),
      '127.0.0.1'
    );
    assert.equal(
      getClientIp({
        socket: { remoteAddress: '127.0.0.1' },
        headers: { 'x-real-ip': '198.51.100.22', 'cf-connecting-ip': '5.6.7.8' },
      }),
      '198.51.100.22'
    );
    // When TRUST_CF_HEADER === 'true', cf-connecting-ip is used if x-real-ip absent
    process.env.TRUST_CF_HEADER = 'true';
    assert.equal(
      getClientIp({
        socket: { remoteAddress: '127.0.0.1' },
        headers: { 'cf-connecting-ip': '198.51.100.99' },
      }),
      '198.51.100.99'
    );
  } finally {
    if (prev === undefined) delete process.env.TRUST_CF_HEADER;
    else process.env.TRUST_CF_HEADER = prev;
  }
});

test('P0-3: JWT fail-closed, POST /api/v1/auth/logout, and reset-password session revocation + anti-enumeration', async () => {
  const u1 = createUserAndToken({ username: 'sec_logout_u', email: 'sec_logout@example.com' });

  // Token without jti must fail closed
  const noJtiToken = signToken({ uid: u1.uid, role: 'user', tv: 1 });
  const rNoJti = await api('/api/v1/auth/me', { token: noJtiToken });
  assert.equal(rNoJti.status, 401);

  // Valid token works
  const rOk = await api('/api/v1/auth/me', { token: u1.token });
  assert.equal(rOk.status, 200);

  // Logout revokes current session immediately
  const rLogout = await api('/api/v1/auth/logout', { method: 'POST', token: u1.token });
  assert.equal(rLogout.status, 200);
  assert.equal(rLogout.json.ok, true);

  const rAfterLogout = await api('/api/v1/auth/me', { token: u1.token });
  assert.equal(rAfterLogout.status, 401);

  // Anti-enumeration on reset-password: non-existent email and wrong code return identical 400 INVALID_CODE
  const rNoEmail = await api('/api/v1/auth/reset-password', {
    method: 'POST',
    body: { email: 'nonexistent@example.com', code: '123456', newPassword: 'NewPassword123!' },
  });
  const rBadOtp = await api('/api/v1/auth/reset-password', {
    method: 'POST',
    body: { email: 'sec_logout@example.com', code: '000000', newPassword: 'NewPassword123!' },
  });
  assert.equal(rNoEmail.status, 400);
  assert.equal(rBadOtp.status, 400);
  assert.equal(rNoEmail.json.code, 'INVALID_CODE');
  assert.equal(rBadOtp.json.code, 'INVALID_CODE');
  assert.equal(rNoEmail.json.message, rBadOtp.json.message);

  // Reset password revokes all active user_sessions
  const u2 = createUserAndToken({ username: 'sec_reset_u', email: 'sec_reset@example.com' });
  const exp = new Date(Date.now() + 10 * 60_000).toISOString();
  db.prepare(
    `INSERT INTO email_verifications (email, purpose, code_hash, code, attempts, ip, expires_at, used, created_at)
     VALUES (?, 'reset', ?, '', 0, '127.0.0.1', ?, 0, ?)`
  ).run('sec_reset@example.com', hashOtp('sec_reset@example.com', 'reset', '654321'), exp, new Date().toISOString());

  const rReset = await api('/api/v1/auth/reset-password', {
    method: 'POST',
    body: { email: 'sec_reset@example.com', code: '654321', newPassword: 'ResetPassword99!' },
  });
  assert.equal(rReset.status, 200);
  const sessRow = db.prepare('SELECT revoked FROM user_sessions WHERE jti = ?').get(u2.jti);
  assert.equal(sessRow.revoked, 1);
  const rAfterReset = await api('/api/v1/auth/me', { token: u2.token });
  assert.equal(rAfterReset.status, 401);
});

test('P0-4: Cross-tenant group IDOR blocked on POST/PUT/batch, PUT supports groupName & rejects empty name, sessions preserves MOBILE', async () => {
  const userA = createUserAndToken({ username: 'tenant_a', email: 'tenant_a@example.com' });
  const userB = createUserAndToken({ username: 'tenant_b', email: 'tenant_b@example.com' });

  const grpB = db
    .prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)')
    .run(userB.uid, 'B-Secret-Group', new Date().toISOString());
  const grpBId = Number(grpB.lastInsertRowid);

  // POST /api/v1/devices with B's groupId -> 400 INVALID_GROUP
  const rPostIdor = await api('/api/v1/devices', {
    method: 'POST',
    token: userA.token,
    body: { name: 'DevA1', remoteId: '111222333', groupId: grpBId },
  });
  assert.equal(rPostIdor.status, 400);
  assert.equal(rPostIdor.json.code, 'INVALID_GROUP');

  // Create valid device for A
  const rCreate = await api('/api/v1/devices', {
    method: 'POST',
    token: userA.token,
    body: { name: 'DevA1', remoteId: '111222333', groupName: 'A-Group' },
  });
  assert.equal(rCreate.status, 201);
  const devId = rCreate.json.id;

  // PUT /api/v1/devices/:id with B's groupId -> 400 INVALID_GROUP
  const rPutIdor = await api(`/api/v1/devices/${devId}`, {
    method: 'PUT',
    token: userA.token,
    body: { groupId: grpBId },
  });
  assert.equal(rPutIdor.status, 400);
  assert.equal(rPutIdor.json.code, 'INVALID_GROUP');

  // PUT /api/v1/devices/:id with empty name -> 400 INVALID_DEVICE
  const rEmptyName = await api(`/api/v1/devices/${devId}`, {
    method: 'PUT',
    token: userA.token,
    body: { name: '   ' },
  });
  assert.equal(rEmptyName.status, 400);
  assert.equal(rEmptyName.json.code, 'INVALID_DEVICE');

  // PUT /api/v1/devices/:id with groupName creates/updates group
  const rPutGroupName = await api(`/api/v1/devices/${devId}`, {
    method: 'PUT',
    token: userA.token,
    body: { groupName: 'A-New-Group' },
  });
  assert.equal(rPutGroupName.status, 200);
  const updatedDev = db
    .prepare('SELECT d.group_id, g.name FROM devices d LEFT JOIN device_groups g ON d.group_id = g.id WHERE d.id = ?')
    .get(devId);
  assert.equal(updatedDev.name, 'A-New-Group');

  // POST /api/v1/devices/batch move_group with B's groupId -> 400 INVALID_GROUP
  const rBatchIdor = await api('/api/v1/devices/batch', {
    method: 'POST',
    token: userA.token,
    body: { action: 'move_group', ids: [devId], groupId: grpBId },
  });
  assert.equal(rBatchIdor.status, 400);
  assert.equal(rBatchIdor.json.code, 'INVALID_GROUP');

  // POST /api/v1/sessions preserves 'MOBILE'
  const rSess = await api('/api/v1/sessions', {
    method: 'POST',
    token: userA.token,
    body: { sourceDeviceId: 'MOBILE', targetDeviceId: '111222333', targetName: 'DevA1', mode: 'desktop' },
  });
  assert.equal(rSess.status, 201);
  const sessLog = db.prepare('SELECT source_device_id FROM session_logs ORDER BY id DESC LIMIT 1').get();
  assert.equal(sessLog.source_device_id, 'MOBILE');
});

test('P0-5 & WSS: Heartbeat spoofing returns 403 without flipping is_online, and WSS locks mode to rec.mode', async () => {
  const owner = createUserAndToken({ username: 'hb_owner', email: 'hb_owner@example.com' });
  const remoteId = '444555666';
  const realSecret = 'host-secret-0123456789abcdef';
  const pwdHash = crypto.createHash('sha256').update('MyRemotePass').digest('hex');

  await api('/api/v1/devices', {
    method: 'POST',
    token: owner.token,
    body: { name: 'HostPC', remoteId },
  });

  // Initial legitimate heartbeat binds host_secret_hash
  const rHb1 = await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: { remoteId, passwordHash: pwdHash, hostSecret: realSecret, hostname: 'RealHost' },
  });
  assert.equal(rHb1.status, 200);

  // Set device offline in DB, then attempt spoofed heartbeat with wrong secret
  db.prepare('UPDATE devices SET is_online = 0 WHERE remote_id = ?').run(remoteId);
  const rSpoof = await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: { remoteId, hostSecret: 'wrong-secret-00000000000000', hostname: 'FakeHost' },
  });
  assert.equal(rSpoof.status, 403);
  const devAfterSpoof = db.prepare('SELECT is_online, hostname FROM devices WHERE remote_id = ?').get(remoteId);
  assert.equal(devAfterSpoof.is_online, 0);
  assert.notEqual(devAfterSpoof.hostname, 'FakeHost');

  // WSS: unknown host rejected with 403
  const wsUnknown = await wsConnectAndReadFirstMessage(
    `/ws/mobile?role=host&deviceId=888777666&hostSecret=unregistered-secret-123456`
  );
  assert.ok(wsUnknown.statusLine.includes('403'));

  // WSS: legitimate host connects, controller with 'view' ticket tries URL mode=desktop -> must be locked to 'view'
  const wsHost = await wsConnectAndReadFirstMessage(
    `/ws/mobile?role=host&deviceId=${remoteId}&hostSecret=${encodeURIComponent(realSecret)}`
  );
  assert.equal(wsHost.message?.type, 'host_ready');

  const viewTicket = issueMobileSessionTicket(remoteId, 'view');
  const wsCtrl = await wsConnectAndReadFirstMessage(
    `/ws/mobile?role=controller&deviceId=${remoteId}&ticket=${viewTicket}&mode=desktop`
  );
  assert.equal(wsCtrl.message?.type, 'connected');
  assert.equal(wsCtrl.message?.mode, 'view', 'WSS must ignore URL mode and enforce ticket rec.mode');

  wsCtrl.socket?.destroy();
  wsHost.socket?.destroy();
});

test('P1-1 & DB Inspector: Invalid JSON returns 400, oversized gzip returns 413, DB inspector uses rowid & masks secrets', async () => {
  const admin = createUserAndToken({ username: 'sec_admin', email: 'sec_admin@example.com', role: 'admin' });
  const victim = createUserAndToken({ username: 'sec_victim', email: 'sec_victim@example.com' });

  // Invalid JSON -> 400 INVALID_JSON
  const rBadJson = await api('/api/v1/auth/login', {
    method: 'POST',
    body: '{invalid-json',
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(rBadJson.status, 400);
  assert.equal(rBadJson.json.code, 'INVALID_JSON');

  // Gzip bomb (> 2MB decompressed) -> 413 PAYLOAD_TOO_LARGE
  const hugeJson = Buffer.from(JSON.stringify({ pad: 'A'.repeat(2.5 * 1024 * 1024) }));
  const gzBomb = zlib.gzipSync(hugeJson);
  const rBomb = await api('/api/v1/telemetry/ingest', {
    method: 'POST',
    body: gzBomb,
    headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
  });
  assert.equal(rBomb.status, 413);
  assert.equal(rBomb.json.code, 'PAYLOAD_TOO_LARGE');

  // Admin disable user revokes sessions & bumps token_version; non-existent returns 404
  const rNotFound = await api('/api/v1/admin/users/999999/status', {
    method: 'PUT',
    token: admin.token,
    body: { status: 'disabled' },
  });
  assert.equal(rNotFound.status, 404);

  const rDisable = await api(`/api/v1/admin/users/${victim.uid}/status`, {
    method: 'PUT',
    token: admin.token,
    body: { status: 'disabled' },
  });
  assert.equal(rDisable.status, 200);
  const rVictimAfter = await api('/api/v1/auth/me', { token: victim.token });
  assert.equal(rVictimAfter.status, 401);

  // DB inspector works on non-id tables (rowid) and masks pwd_hash / host_secret_hash / jti
  const rTables = await api('/api/v1/admin/db/tables', { token: admin.token });
  assert.equal(rTables.status, 200);
  const tableNames = rTables.json.tables.map((t) => t.name);
  assert.ok(tableNames.includes('device_auth_hashes'));
  assert.ok(tableNames.includes('security_settings'));

  const rSettingsTable = await api('/api/v1/admin/db/table/security_settings', { token: admin.token });
  assert.equal(rSettingsTable.status, 200);
  assert.ok(Array.isArray(rSettingsTable.json.rows));

  const rHashTable = await api('/api/v1/admin/db/table/device_auth_hashes', { token: admin.token });
  assert.equal(rHashTable.status, 200);
  assert.ok(rHashTable.json.rows.length > 0);
  assert.equal(rHashTable.json.rows[0].pwd_hash, '[SHA-256]');
  assert.equal(rHashTable.json.rows[0].host_secret_hash, '[SHA-256]');

  const rSessTable = await api('/api/v1/admin/db/table/user_sessions', { token: admin.token });
  assert.equal(rSessTable.status, 200);
  assert.equal(rSessTable.json.rows[0].jti, '[REDACTED]');
});
