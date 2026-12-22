import fs from 'node:fs';
import os from 'node:os';

export function initAnalyticsSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS web_visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_str TEXT NOT NULL,
      visitor_id TEXT DEFAULT '',
      ip TEXT NOT NULL,
      country TEXT DEFAULT '未知',
      region TEXT DEFAULT '',
      city TEXT DEFAULT '',
      isp TEXT DEFAULT '',
      device_type TEXT DEFAULT 'Desktop',
      os_name TEXT DEFAULT 'Unknown',
      browser TEXT DEFAULT 'Unknown',
      path TEXT DEFAULT '/',
      referrer TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS download_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_str TEXT NOT NULL,
      version TEXT DEFAULT '1.7.1',
      file_name TEXT DEFAULT 'JubaoDesk-Setup-1.7.1-x64.exe',
      bytes_size INTEGER NOT NULL DEFAULT 139690000,
      ip TEXT NOT NULL,
      country TEXT DEFAULT '未知',
      city TEXT DEFAULT '',
      os_name TEXT DEFAULT 'Windows',
      referrer TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS install_activations (
      device_id TEXT PRIMARY KEY,
      hostname TEXT DEFAULT '',
      os_name TEXT DEFAULT 'Windows',
      app_version TEXT DEFAULT '1.7.1',
      first_ip TEXT DEFAULT '',
      last_ip TEXT DEFAULT '',
      country TEXT DEFAULT '未知',
      city TEXT DEFAULT '',
      first_seen_date TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      heartbeat_count INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS traffic_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_str TEXT NOT NULL,
      iface TEXT NOT NULL DEFAULT 'eth0',
      rx_bytes INTEGER NOT NULL DEFAULT 0,
      tx_bytes INTEGER NOT NULL DEFAULT 0,
      rx_delta INTEGER NOT NULL DEFAULT 0,
      tx_delta INTEGER NOT NULL DEFAULT 0,
      rx_mbps REAL NOT NULL DEFAULT 0,
      tx_mbps REAL NOT NULL DEFAULT 0,
      cpu_load REAL NOT NULL DEFAULT 0,
      mem_used_pct REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_traffic_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_str TEXT NOT NULL,
      subject_key TEXT NOT NULL,
      username TEXT DEFAULT '访客',
      ip TEXT DEFAULT '',
      country TEXT DEFAULT '未知',
      api_requests INTEGER NOT NULL DEFAULT 0,
      api_bytes INTEGER NOT NULL DEFAULT 0,
      remote_sessions INTEGER NOT NULL DEFAULT 0,
      download_bytes INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(date_str, subject_key)
    );

    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_str TEXT NOT NULL,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'medium',
      ip TEXT NOT NULL,
      country TEXT DEFAULT '未知',
      path TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      action TEXT NOT NULL DEFAULT 'blocked',
      detail TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_visits_date ON web_visits(date_str, id DESC);
    CREATE INDEX IF NOT EXISTS idx_visits_ip ON web_visits(ip);
    CREATE INDEX IF NOT EXISTS idx_downloads_date ON download_events(date_str, id DESC);
    CREATE INDEX IF NOT EXISTS idx_installs_date ON install_activations(first_seen_date);
    CREATE INDEX IF NOT EXISTS idx_traffic_date ON traffic_samples(date_str, id DESC);
    CREATE INDEX IF NOT EXISTS idx_user_traffic_date ON user_traffic_stats(date_str, api_bytes DESC);
    CREATE INDEX IF NOT EXISTS idx_sec_events_date ON security_events(date_str, id DESC);
  `);

  const now = new Date().toISOString();
  const defaults = [
    ['block_cn_ip', 'false'],
    ['anti_red_bot_shield', 'true'],
    ['cc_rate_limit', 'true'],
    ['ip_whitelist', '127.0.0.1'],
  ];
  const ins = db.prepare('INSERT OR IGNORE INTO security_settings (key, value, updated_at) VALUES (?, ?, ?)');
  for (const [k, v] of defaults) ins.run(k, v, now);
}

export function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

export function parseUserAgent(ua = '') {
  const s = String(ua || '');
  let deviceType = 'Desktop';
  if (/Mobile|Android|iPhone|iPod/i.test(s)) deviceType = 'Mobile';
  else if (/iPad|Tablet/i.test(s)) deviceType = 'Tablet';
  else if (/JubaoDesk-Desktop/i.test(s)) deviceType = 'Desktop App';

  let osName = 'Unknown';
  if (/Windows/i.test(s)) osName = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(s)) osName = 'macOS';
  else if (/Android/i.test(s)) osName = 'Android';
  else if (/iPhone|iPad|iOS/i.test(s)) osName = 'iOS';
  else if (/Linux/i.test(s)) osName = 'Linux';

  let browser = 'Other';
  if (/JubaoDesk-Desktop/i.test(s)) browser = 'JubaoDesk Client';
  else if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/Chrome\//i.test(s)) browser = 'Chrome';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s)) browser = 'Safari';
  else if (/curl|python|wget|Go-http/i.test(s)) browser = 'CLI/Bot';

  return { deviceType, osName, browser };
}

export function recordWebVisit(db, { visitorId, ip, geo, path, referrer, userAgent }) {
  const now = new Date().toISOString();
  const d = now.slice(0, 10);
  const parsed = parseUserAgent(userAgent);
  db.prepare(
    `INSERT INTO web_visits (date_str, visitor_id, ip, country, region, city, isp, device_type, os_name, browser, path, referrer, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    d,
    String(visitorId || ip),
    ip,
    geo?.country || '未知',
    geo?.region || '',
    geo?.city || '',
    geo?.isp || '',
    parsed.deviceType,
    parsed.osName,
    parsed.browser,
    String(path || '/').slice(0, 200),
    String(referrer || '').slice(0, 300),
    String(userAgent || '').slice(0, 300),
    now
  );
}

export function recordDownloadEvent(db, { version, fileName, bytesSize, ip, geo, userAgent, referrer }) {
  const now = new Date().toISOString();
  const d = now.slice(0, 10);
  const parsed = parseUserAgent(userAgent);
  const size = Number(bytesSize || 139690000);
  db.prepare(
    `INSERT INTO download_events (date_str, version, file_name, bytes_size, ip, country, city, os_name, referrer, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    d,
    String(version || '1.7.1'),
    String(fileName || 'JubaoDesk-Setup-1.7.1-x64.exe'),
    size,
    ip,
    geo?.country || '未知',
    geo?.city || '',
    parsed.osName,
    String(referrer || '').slice(0, 300),
    now
  );
  recordUserTraffic(db, {
    subjectKey: `ip:${ip}`,
    username: '下载访客',
    ip,
    country: geo?.country || '未知',
    downloadBytes: size,
  });
}

export function recordInstallHeartbeat(db, { deviceId, hostname, osName, appVersion, ip, geo }) {
  const now = new Date().toISOString();
  const d = now.slice(0, 10);
  const existing = db.prepare('SELECT device_id FROM install_activations WHERE device_id = ?').get(deviceId);
  if (!existing) {
    db.prepare(
      `INSERT INTO install_activations (device_id, hostname, os_name, app_version, first_ip, last_ip, country, city, first_seen_date, first_seen_at, last_seen_at, heartbeat_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(
      deviceId,
      String(hostname || ''),
      String(osName || 'Windows'),
      String(appVersion || '1.7.1'),
      ip,
      ip,
      geo?.country || '未知',
      geo?.city || '',
      d,
      now,
      now
    );
  } else {
    db.prepare(
      `UPDATE install_activations
       SET hostname = CASE WHEN ? != '' THEN ? ELSE hostname END,
           os_name = CASE WHEN ? != '' THEN ? ELSE os_name END,
           app_version = CASE WHEN ? != '' THEN ? ELSE app_version END,
           last_ip = ?,
           country = CASE WHEN ? != '' AND ? != '未知地区' THEN ? ELSE country END,
           city = CASE WHEN ? != '' THEN ? ELSE city END,
           last_seen_at = ?,
           heartbeat_count = heartbeat_count + 1
       WHERE device_id = ?`
    ).run(
      String(hostname || ''),
      String(hostname || ''),
      String(osName || ''),
      String(osName || ''),
      String(appVersion || ''),
      String(appVersion || ''),
      ip,
      geo?.country || '',
      geo?.country || '',
      geo?.country || '',
      geo?.city || '',
      geo?.city || '',
      now,
      deviceId
    );
  }
}

export function recordUserTraffic(
  db,
  { subjectKey, username = '访客', ip = '', country = '未知', apiRequests = 0, apiBytes = 0, remoteSessions = 0, downloadBytes = 0 }
) {
  try {
    const now = new Date().toISOString();
    const d = now.slice(0, 10);
    db.prepare(
      `INSERT INTO user_traffic_stats (date_str, subject_key, username, ip, country, api_requests, api_bytes, remote_sessions, download_bytes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date_str, subject_key) DO UPDATE SET
         username = CASE WHEN excluded.username != '访客' THEN excluded.username ELSE user_traffic_stats.username END,
         ip = CASE WHEN excluded.ip != '' THEN excluded.ip ELSE user_traffic_stats.ip END,
         country = CASE WHEN excluded.country != '未知' THEN excluded.country ELSE user_traffic_stats.country END,
         api_requests = user_traffic_stats.api_requests + excluded.api_requests,
         api_bytes = user_traffic_stats.api_bytes + excluded.api_bytes,
         remote_sessions = user_traffic_stats.remote_sessions + excluded.remote_sessions,
         download_bytes = user_traffic_stats.download_bytes + excluded.download_bytes,
         updated_at = excluded.updated_at`
    ).run(d, subjectKey, username, ip, country, apiRequests, apiBytes, remoteSessions, downloadBytes, now);
  } catch {
    // non-fatal
  }
}

export function recordSecurityEvent(db, { eventType, severity = 'medium', ip, country = '未知', path = '', userAgent = '', action = 'blocked', detail = '' }) {
  try {
    const now = new Date().toISOString();
    const d = now.slice(0, 10);
    db.prepare(
      `INSERT INTO security_events (date_str, event_type, severity, ip, country, path, user_agent, action, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      d,
      String(eventType),
      String(severity),
      String(ip || 'unknown'),
      String(country || '未知'),
      String(path || '').slice(0, 200),
      String(userAgent || '').slice(0, 240),
      String(action),
      String(detail || '').slice(0, 300),
      now
    );
  } catch {
    // non-fatal
  }
}

export function getSecuritySettings(db) {
  const rows = db.prepare('SELECT key, value FROM security_settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export function updateSecuritySetting(db, key, value) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO security_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, String(value), now);
}

/** Read real Linux /proc/net/dev host interface counters (eth0 / ens*) */
export function readHostNetworkStats() {
  try {
    if (!fs.existsSync('/proc/net/dev')) return null;
    const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
    let best = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || !line.includes(':')) continue;
      const [ifaceRaw, rest] = line.split(':');
      const iface = ifaceRaw.trim();
      if (iface === 'lo' || iface.startsWith('docker') || iface.startsWith('br-') || iface.startsWith('veth')) continue;
      const parts = rest.trim().split(/\s+/);
      const rxBytes = Number(parts[0] || 0);
      const txBytes = Number(parts[8] || 0);
      if (!best || rxBytes + txBytes > best.rxBytes + best.txBytes) {
        best = { iface, rxBytes, txBytes };
      }
    }
    return best;
  } catch {
    return null;
  }
}

let lastSample = null;
export function collectServerTrafficSample(db) {
  try {
    const net = readHostNetworkStats();
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const d = now.slice(0, 10);
    const totalMem = os.totalmem() || 1;
    const freeMem = os.freemem() || 0;
    const memPct = Number((((totalMem - freeMem) / totalMem) * 100).toFixed(1));
    const cpuLoad = Number((os.loadavg()[0] || 0).toFixed(2));

    if (!net) return null;
    let rxDelta = 0;
    let txDelta = 0;
    let rxMbps = 0;
    let txMbps = 0;
    if (lastSample && lastSample.iface === net.iface && nowMs > lastSample.ts) {
      const sec = (nowMs - lastSample.ts) / 1000;
      rxDelta = Math.max(0, net.rxBytes - lastSample.rxBytes);
      txDelta = Math.max(0, net.txBytes - lastSample.txBytes);
      rxMbps = Number(((rxDelta * 8) / (sec * 1_000_000)).toFixed(3));
      txMbps = Number(((txDelta * 8) / (sec * 1_000_000)).toFixed(3));
    }
    lastSample = { iface: net.iface, rxBytes: net.rxBytes, txBytes: net.txBytes, ts: nowMs };

    db.prepare(
      `INSERT INTO traffic_samples (date_str, iface, rx_bytes, tx_bytes, rx_delta, tx_delta, rx_mbps, tx_mbps, cpu_load, mem_used_pct, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(d, net.iface, net.rxBytes, net.txBytes, rxDelta, txDelta, rxMbps, txMbps, cpuLoad, memPct, now);

    // Keep last 7 days of minute-level samples
    const cutoff = new Date(nowMs - 7 * 86400_000).toISOString();
    db.prepare('DELETE FROM traffic_samples WHERE created_at < ?').run(cutoff);
    return { iface: net.iface, rxBytes: net.rxBytes, txBytes: net.txBytes, rxMbps, txMbps, cpuLoad, memPct };
  } catch {
    return null;
  }
}

export function getDailyGrowthStats(db, days = 14) {
  const safeDays = Math.min(60, Math.max(1, Number(days || 14)));
  const dates = [];
  for (let i = safeDays - 1; i >= 0; i--) {
    dates.push(new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10));
  }
  const since = dates[0];

  const visitRows = db
    .prepare(
      `SELECT date_str, COUNT(*) as pv, COUNT(DISTINCT ip) as uv
       FROM web_visits WHERE date_str >= ? GROUP BY date_str`
    )
    .all(since);
  const dlRows = db
    .prepare(`SELECT date_str, COUNT(*) as downloads FROM download_events WHERE date_str >= ? GROUP BY date_str`)
    .all(since);
  const instRows = db
    .prepare(`SELECT first_seen_date as date_str, COUNT(*) as installs FROM install_activations WHERE first_seen_date >= ? GROUP BY first_seen_date`)
    .all(since);
  const sessRows = db
    .prepare(`SELECT substr(created_at, 1, 10) as date_str, COUNT(*) as sessions FROM session_logs WHERE substr(created_at, 1, 10) >= ? GROUP BY date_str`)
    .all(since);

  const vMap = Object.fromEntries(visitRows.map((r) => [r.date_str, r]));
  const dMap = Object.fromEntries(dlRows.map((r) => [r.date_str, r.downloads]));
  const iMap = Object.fromEntries(instRows.map((r) => [r.date_str, r.installs]));
  const sMap = Object.fromEntries(sessRows.map((r) => [r.date_str, r.sessions]));

  return dates.map((d) => ({
    date: d,
    pv: vMap[d]?.pv || 0,
    uv: vMap[d]?.uv || 0,
    downloads: dMap[d] || 0,
    installs: iMap[d] || 0,
    sessions: sMap[d] || 0,
  }));
}
