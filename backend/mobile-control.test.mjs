import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jubaodesk-mobile-ctrl-test-'));
process.env.JUBAODESK_DB_PATH = path.join(tmpDir, 'test.db');
process.env.TELEMETRY_ENABLED = 'false';

const { db, hashPassword, signToken } = await import('./db.mjs');
const { server, guardian, normalizeDeviceType } = await import('./server.mjs');

let baseUrl = '';
let port = 0;

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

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
  const reqHeaders = { 'User-Agent': 'JubaoDesk-Desktop/1.8.8', ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${p}`, { method, headers: reqHeaders, body: payload });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function encodeClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = 0x80 | len;
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, mask, masked]);
}

function connectWs(wsPath) {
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
    const queue = [];
    const waiters = [];

    function pushMsg(msg) {
      if (waiters.length > 0) {
        const w = waiters.shift();
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    }

    function drainFrames() {
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        if (buf.length < offset + len) return;
        const payload = buf.subarray(offset, offset + len);
        buf = buf.subarray(offset + len);
        if (opcode === 0x1) {
          pushMsg(JSON.parse(payload.toString('utf8')));
        }
      }
    }

    const upgradeTimer = setTimeout(() => {
      sock.destroy();
      reject(new Error(`WS upgrade timeout for ${wsPath}`));
    }, 3000);

    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const head = buf.subarray(0, idx).toString('utf8');
        clearTimeout(upgradeTimer);
        if (!head.startsWith('HTTP/1.1 101')) {
          sock.destroy();
          return reject(new Error(`WS upgrade rejected: ${head.split('\r\n')[0]}`));
        }
        upgraded = true;
        buf = buf.subarray(idx + 4);
        resolve({
          send(obj) {
            sock.write(encodeClientTextFrame(JSON.stringify(obj)));
          },
          nextMessage(timeoutMs = 3000) {
            if (queue.length > 0) return Promise.resolve(queue.shift());
            return new Promise((res, rej) => {
              const timer = setTimeout(() => rej(new Error('WS message timeout')), timeoutMs);
              waiters.push({ resolve: res, reject: rej, timer });
            });
          },
          close() {
            try {
              sock.destroy();
            } catch {
              // ignore
            }
          },
        });
      }
      if (upgraded) drainFrames();
    });

    sock.on('error', (err) => {
      clearTimeout(upgradeTimer);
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

test('normalizeDeviceType handles explicit types, osName inference, and windows fallback', () => {
  assert.equal(normalizeDeviceType('android', 'Windows 11'), 'android');
  assert.equal(normalizeDeviceType('IOS', ''), 'ios');
  assert.equal(normalizeDeviceType('windows', 'Android 14'), 'windows');
  assert.equal(normalizeDeviceType('', 'Android 14'), 'android');
  assert.equal(normalizeDeviceType(undefined, 'iPhone OS 18.1'), 'ios');
  assert.equal(normalizeDeviceType(undefined, 'iPadOS 18'), 'ios');
  assert.equal(normalizeDeviceType(undefined, ''), 'windows');
  assert.equal(normalizeDeviceType('unknown', 'Linux'), 'windows');
});

test('Heartbeat + verify-password + devices/admin APIs propagate android/ios targetType and keep windows backward compatibility', async () => {
  const user = createUserAndToken({ username: 'mob_ctrl_u', email: 'mob_ctrl@example.com' });
  const admin = createUserAndToken({ username: 'mob_ctrl_adm', email: 'mob_ctrl_adm@example.com', role: 'admin' });

  const androidId = '810000101';
  const androidPwdHash = sha256('android-pass-1');
  const androidSecret = 'android-host-secret-1234567890';

  const iosId = '810000102';
  const iosPwdHash = sha256('ios-pass-2');
  const iosSecret = 'ios-host-secret-1234567890';

  const legacyPcId = '810000103';
  const legacyPwdHash = sha256('pc-pass-3');
  const legacySecret = 'pc-host-secret-1234567890';

  // 1. Android guest phone heartbeat (not yet bound to account)
  const hbAndroid = await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: {
      remoteId: androidId,
      hostname: 'Pixel 9 Pro',
      osName: 'Android 15',
      deviceType: 'android',
      passwordHash: androidPwdHash,
      hostSecret: androidSecret,
    },
  });
  assert.equal(hbAndroid.status, 200);
  assert.equal(hbAndroid.json.deviceType, 'android');

  // Verify guest Android phone returns targetType: 'android' + sessionTicket
  const verAndroid = await api('/api/v1/devices/verify-password', {
    method: 'POST',
    body: { remoteId: androidId, passwordHash: androidPwdHash, mode: 'desktop' },
  });
  assert.equal(verAndroid.status, 200);
  assert.equal(verAndroid.json.verified, true);
  assert.equal(verAndroid.json.targetType, 'android');
  assert.ok(typeof verAndroid.json.sessionTicket === 'string' && verAndroid.json.sessionTicket.length >= 32);

  // Minimal subsequent heartbeat without deviceType/osName must NOT overwrite android back to windows
  const hbAndroidMin = await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: { remoteId: androidId, passwordHash: androidPwdHash, hostSecret: androidSecret },
  });
  assert.equal(hbAndroidMin.status, 200);
  const verAndroidAgain = await api('/api/v1/devices/verify-password', {
    method: 'POST',
    body: { remoteId: androidId, passwordHash: androidPwdHash },
  });
  assert.equal(verAndroidAgain.json.targetType, 'android');

  // 2. iOS phone heartbeat inferred via osName
  const hbIos = await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: {
      remoteId: iosId,
      hostname: 'iPhone 16 Pro',
      osName: 'iOS 18.2',
      passwordHash: iosPwdHash,
      hostSecret: iosSecret,
    },
  });
  assert.equal(hbIos.status, 200);
  assert.equal(hbIos.json.deviceType, 'ios');

  const verIos = await api('/api/v1/devices/verify-password', {
    method: 'POST',
    body: { remoteId: iosId, passwordHash: iosPwdHash, mode: 'view' },
  });
  assert.equal(verIos.status, 200);
  assert.equal(verIos.json.verified, true);
  assert.equal(verIos.json.targetType, 'ios');
  assert.ok(typeof verIos.json.sessionTicket === 'string' && verIos.json.sessionTicket.length >= 32);

  // 3. Legacy PC heartbeat without deviceType defaults to windows
  const hbLegacy = await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: {
      remoteId: legacyPcId,
      hostname: 'WIN-LEGACY',
      passwordHash: legacyPwdHash,
      hostSecret: legacySecret,
    },
  });
  assert.equal(hbLegacy.status, 200);
  const verLegacy = await api('/api/v1/devices/verify-password', {
    method: 'POST',
    body: { remoteId: legacyPcId, passwordHash: legacyPwdHash },
  });
  assert.equal(verLegacy.status, 200);
  assert.equal(verLegacy.json.verified, true);
  assert.equal(verLegacy.json.targetType, 'windows');

  // 4. POST /devices, /sync-self, /merge-local persist deviceType & GET /devices + /admin/devices return it
  const addAndroid = await api('/api/v1/devices', {
    method: 'POST',
    token: user.token,
    body: { name: 'My Pixel', remoteId: androidId, deviceType: 'android', osName: 'Android 15' },
  });
  assert.equal(addAndroid.status, 201);

  const syncIos = await api('/api/v1/devices/sync-self', {
    method: 'POST',
    token: user.token,
    body: { remoteId: iosId, hostname: 'My iPhone', deviceType: 'ios', osName: 'iOS 18.2' },
  });
  assert.equal(syncIos.status, 201);
  assert.equal(syncIos.json.deviceType, 'ios');

  const mergeLegacy = await api('/api/v1/devices/merge-local', {
    method: 'POST',
    token: user.token,
    body: { devices: [{ name: 'Legacy Office PC', remoteId: legacyPcId }] },
  });
  assert.equal(mergeLegacy.status, 200);
  assert.equal(mergeLegacy.json.merged, 1);

  const listRes = await api('/api/v1/devices?page=1&pageSize=20', { token: user.token });
  assert.equal(listRes.status, 200);
  const byId = Object.fromEntries(listRes.json.devices.map((d) => [d.remoteId, d]));
  assert.equal(byId[androidId].deviceType, 'android');
  assert.equal(byId[iosId].deviceType, 'ios');
  assert.equal(byId[legacyPcId].deviceType, 'windows');

  const adminList = await api('/api/v1/admin/devices?page=1&pageSize=20', { token: admin.token });
  assert.equal(adminList.status, 200);
  const adminById = Object.fromEntries(adminList.json.devices.map((d) => [d.remote_id, d]));
  assert.equal(adminById[androidId].deviceType, 'android');
  assert.equal(adminById[iosId].deviceType, 'ios');
  assert.equal(adminById[legacyPcId].deviceType, 'windows');
});

test('WSS relay propagates hostType=android (and defaults to windows) and transparently relays PC->mobile commands', async () => {
  const androidId = '820000201';
  const pwdHash = sha256('ws-android-pass');
  const hostSecret = 'ws-android-secret-1234567890';

  await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: {
      remoteId: androidId,
      hostname: 'Xiaomi 15',
      osName: 'Android 15',
      deviceType: 'android',
      passwordHash: pwdHash,
      hostSecret,
    },
  });

  const hostWs = await connectWs(
    `/ws/mobile?role=host&deviceId=${androidId}&hostSecret=${encodeURIComponent(hostSecret)}&deviceType=android`
  );
  try {
    const ready = await hostWs.nextMessage();
    assert.equal(ready.type, 'host_ready');
    assert.equal(ready.deviceId, androidId);

    const ver = await api('/api/v1/devices/verify-password', {
      method: 'POST',
      body: { remoteId: androidId, passwordHash: pwdHash, mode: 'desktop' },
    });
    assert.equal(ver.json.verified, true);
    assert.equal(ver.json.hostOnline, true);
    assert.equal(ver.json.targetType, 'android');

    const ctrlWs = await connectWs(
      `/ws/mobile?role=controller&deviceId=${androidId}&ticket=${encodeURIComponent(ver.json.sessionTicket)}&clientName=PC-Master`
    );
    try {
      const connected = await ctrlWs.nextMessage();
      assert.equal(connected.type, 'connected');
      assert.equal(connected.deviceId, androidId);
      assert.equal(connected.mode, 'desktop');
      assert.equal(connected.hostType, 'android');

      const sessionStart = await hostWs.nextMessage();
      assert.equal(sessionStart.type, 'session_start');
      assert.equal(sessionStart.mode, 'desktop');

      // PC controller -> Android host commands (tap, swipe, long_press, nav, pointer_hint, text, quality_change, webrtc_*)
      const cmds = [
        { type: 'tap', x: 0.5, y: 0.5 },
        { type: 'swipe', x1: 0.5, y1: 0.8, x2: 0.5, y2: 0.2, durationMs: 280 },
        { type: 'long_press', x: 0.3, y: 0.4, durationMs: 600 },
        { type: 'nav', action: 'back' },
        { type: 'nav', action: 'home' },
        { type: 'nav', action: 'recents' },
        { type: 'pointer_hint', x: 0.42, y: 0.77, label: '点这里' },
        { type: 'text', text: 'Hello 聚宝' },
        { type: 'quality_change', quality: 'hd' },
        { type: 'webrtc_answer', sdp: 'v=0...' },
        { type: 'webrtc_ice', candidate: { candidate: 'candidate:1' } },
        { type: 'webrtc_fallback', reason: 'test' },
        { type: 'frame_ack', seq: 1 },
      ];

      for (const cmd of cmds) {
        ctrlWs.send(cmd);
        const received = await hostWs.nextMessage();
        assert.deepEqual(received, cmd);
      }

      // Host -> PC controller bidirectional relay
      const hostReply = { type: 'webrtc_offer', sdp: 'v=0-offer' };
      hostWs.send(hostReply);
      const ctrlReceived = await ctrlWs.nextMessage();
      assert.deepEqual(ctrlReceived, hostReply);
    } finally {
      ctrlWs.close();
    }
  } finally {
    hostWs.close();
  }

  // Verify legacy host omitting deviceType defaults hostType to 'windows'
  const pcId = '820000202';
  const pcPwdHash = sha256('ws-pc-pass');
  const pcSecret = 'ws-pc-secret-1234567890';
  await api('/api/v1/devices/heartbeat', {
    method: 'POST',
    body: { remoteId: pcId, passwordHash: pcPwdHash, hostSecret: pcSecret },
  });
  const pcHostWs = await connectWs(`/ws/mobile?role=host&deviceId=${pcId}&hostSecret=${encodeURIComponent(pcSecret)}`);
  try {
    await pcHostWs.nextMessage();
    const verPc = await api('/api/v1/devices/verify-password', {
      method: 'POST',
      body: { remoteId: pcId, passwordHash: pcPwdHash },
    });
    const pcCtrlWs = await connectWs(
      `/ws/mobile?role=controller&deviceId=${pcId}&ticket=${encodeURIComponent(verPc.json.sessionTicket)}`
    );
    try {
      const connMsg = await pcCtrlWs.nextMessage();
      assert.equal(connMsg.type, 'connected');
      assert.equal(connMsg.hostType, 'windows');
    } finally {
      pcCtrlWs.close();
    }
  } finally {
    pcHostWs.close();
  }
});
