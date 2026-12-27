import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import {
  db,
  DB_PATH,
  hashPassword,
  verifyPassword,
  hashOtp,
  encryptText,
  decryptText,
  signToken,
  verifyToken,
} from './db.mjs';
import { sendVerificationEmailViaAnyMail } from './anymail.mjs';
import {
  TelemetryClient,
  createTraceId,
  createSpanId,
  parseTraceparent,
  formatTraceparent,
} from './telemetry-core.mjs';
import {
  initTelemetrySchema,
  ingestTelemetryEvents,
  getTopAiIssues,
  getAiIssueContext,
  getAiTrace,
  pruneOldTelemetry,
} from './telemetry-db.mjs';
import {
  initAnalyticsSchema,
  todayStr,
  recordWebVisit,
  recordDownloadEvent,
  recordInstallHeartbeat,
  recordUserTraffic,
  recordSecurityEvent,
  getSecuritySettings,
  updateSecuritySetting,
  readHostNetworkStats,
  collectServerTrafficSample,
  getDailyGrowthStats,
} from './analytics-db.mjs';
import fs from 'node:fs';
import os from 'node:os';
import {
  attachMobileWsRelay,
  issueMobileSessionTicket,
  isHostWsOnline,
  getWsRelayStats,
} from './ws-relay.mjs';
import { AiGuardianAgent } from './ai-guardian.mjs';

initTelemetrySchema(db);
initAnalyticsSchema(db);

const guardian = new AiGuardianAgent({
  db,
  dbPath: DB_PATH,
  getWsStats: getWsRelayStats,
});
guardian.start();

// Collect server host NIC traffic every 60s
collectServerTrafficSample(db);
setInterval(() => {
  collectServerTrafficSample(db);
}, 60_000).unref();

const telemetry = new TelemetryClient({
  service: 'jubaodesk-backend',
  version: '1.9.0',
  buildSha: process.env.BUILD_SHA || 'prod-1.9.0',
  localSink: async (batch) => {
    ingestTelemetryEvents(db, batch);
  },
});

const TELEMETRY_AI_KEY = process.env.TELEMETRY_AI_KEY || '';

// Daily retention cleanup (30 days)
setInterval(() => {
  try {
    pruneOldTelemetry(db, 30);
  } catch {
    // non-fatal
  }
}, 24 * 3600 * 1000).unref();

// Process-level uncaught exception & rejection guards
process.on('uncaughtException', async (err) => {
  try {
    telemetry.captureException(err, { fatal: true, hook: 'uncaughtException' }, { level: 'FATAL' });
    await telemetry.flush(true);
  } finally {
    process.exit(1);
  }
});

process.on('unhandledRejection', async (reason) => {
  try {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    telemetry.captureException(err, { hook: 'unhandledRejection' }, { level: 'ERROR' });
    await telemetry.flush(true);
  } catch {
    // swallow
  }
});

const PORT = Number(process.env.PORT || 3800);
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB DoS guard
const DEVICE_ONLINE_TTL_MS = 45 * 1000;
const geoCache = new Map();
const loginFailMap = new Map(); // key -> { count, resetAt }
const verifyFailMap = new Map(); // key -> { count, resetAt }
const MAX_FAIL_MAP_SIZE = 10000;
const VERIFY_MAX_FAILS = 8;
const VERIFY_WINDOW_MS = 10 * 60 * 1000;

function pruneBoundedMap(map, now) {
  for (const [k, v] of map) {
    if (v.resetAt <= now) map.delete(k);
  }
  while (map.size >= MAX_FAIL_MAP_SIZE) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

// Bounded cache eviction every 5 minutes to prevent OOM under IP/account flood
setInterval(() => {
  const now = Date.now();
  if (geoCache.size > 4000) geoCache.clear();
  for (const [k, v] of loginFailMap) {
    if (v.resetAt <= now) loginFailMap.delete(k);
  }
  for (const [k, v] of verifyFailMap) {
    if (v.resetAt <= now) verifyFailMap.delete(k);
  }
}, 5 * 60 * 1000).unref();

function checkVerifyRateLimit(ip, remoteId) {
  const key = `${ip}:${String(remoteId || '')}`;
  const now = Date.now();
  const entry = verifyFailMap.get(key);
  if (!entry || entry.resetAt <= now) return { limited: false };
  if (entry.count >= VERIFY_MAX_FAILS) {
    return { limited: true, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { limited: false };
}

function recordVerifyFailure(ip, remoteId) {
  const key = `${ip}:${String(remoteId || '')}`;
  const now = Date.now();
  const entry = verifyFailMap.get(key);
  if (!entry || entry.resetAt <= now) {
    if (!entry && verifyFailMap.size >= MAX_FAIL_MAP_SIZE) pruneBoundedMap(verifyFailMap, now);
    verifyFailMap.set(key, { count: 1, resetAt: now + VERIFY_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearVerifyFailure(ip, remoteId) {
  verifyFailMap.delete(`${ip}:${String(remoteId || '')}`);
}

function checkLoginRateLimit(ip, account) {
  const key = `${ip}:${String(account || '').toLowerCase()}`;
  const now = Date.now();
  const entry = loginFailMap.get(key);
  if (!entry || entry.resetAt <= now) return { limited: false };
  if (entry.count >= 10) {
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { limited: true, retryAfter };
  }
  return { limited: false };
}

function recordLoginFailure(ip, account) {
  const key = `${ip}:${String(account || '').toLowerCase()}`;
  const now = Date.now();
  const entry = loginFailMap.get(key);
  if (!entry || entry.resetAt <= now) {
    if (!entry && loginFailMap.size >= MAX_FAIL_MAP_SIZE) pruneBoundedMap(loginFailMap, now);
    loginFailMap.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailure(ip, account) {
  loginFailMap.delete(`${ip}:${String(account || '').toLowerCase()}`);
}

const VALID_DEVICE_TYPES = new Set(['windows', 'android', 'ios']);

export function normalizeDeviceType(raw, osName = '') {
  const explicit = String(raw || '').trim().toLowerCase();
  if (VALID_DEVICE_TYPES.has(explicit)) return explicit;
  const os = String(osName || '').trim().toLowerCase();
  if (os.includes('android')) return 'android';
  if (os.includes('ios') || os.includes('iphone') || os.includes('ipad')) return 'ios';
  return 'windows';
}

function refreshStaleDevicesOffline() {
  const cutoff = new Date(Date.now() - DEVICE_ONLINE_TTL_MS).toISOString();
  db.prepare('UPDATE devices SET is_online = 0 WHERE is_online = 1 AND last_seen_at < ?').run(cutoff);
}

const TRUSTED_LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function getClientIp(req) {
  const remote = String(req?.socket?.remoteAddress || '127.0.0.1').trim();
  let ip = remote;
  if (TRUSTED_LOOPBACK_ADDRS.has(remote)) {
    const realIp = req?.headers?.['x-real-ip'];
    const cfIp = process.env.TRUST_CF_HEADER === 'true' ? req?.headers?.['cf-connecting-ip'] : undefined;
    const picked = realIp || cfIp;
    if (picked) {
      ip = Array.isArray(picked) ? picked[0] : picked;
    }
  }
  ip = String(ip).split(',')[0].trim().replace(/^::ffff:/, '');
  if (ip === '::1') ip = '127.0.0.1';
  return ip || '127.0.0.1';
}

async function lookupGeoIp(ip) {
  if (
    ip === '127.0.0.1' ||
    ip.startsWith('192.168.') ||
    ip.startsWith('10.') ||
    ip.startsWith('172.16.')
  ) {
    return { country: '中国 (本地开发)', region: '本地网络', city: '局域网', isp: 'Localhost' };
  }
  if (geoCache.has(ip)) return geoCache.get(ip);
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 1200);
    const r = await fetch(`http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN`, {
      signal: controller.signal,
    });
    clearTimeout(t);
    const data = await r.json();
    if (data && data.status === 'success') {
      const result = {
        country: data.country || '未知',
        region: data.regionName || '',
        city: data.city || '',
        isp: data.isp || '',
      };
      geoCache.set(ip, result);
      return result;
    }
  } catch {
    // fallback silently
  }
  const fallback = { country: '未知地区', region: '', city: '', isp: '' };
  return fallback;
}

function getGeoFast(ip, req) {
  if (geoCache.has(ip)) return geoCache.get(ip);
  // Warm cache asynchronously so heartbeat / visit endpoints never stall on third-party GeoIP
  lookupGeoIp(ip).catch(() => {});
  const cfCountry = String(req?.headers?.['cf-ipcountry'] || '').trim();
  return { country: cfCountry && cfCountry !== 'XX' ? cfCountry : '未知地区', region: '', city: '', isp: '' };
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': process.env.JUBAODESK_CORS_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, traceparent, X-AI-Read-Key, Content-Encoding',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error('请求体过大（超过 1 MB 限制）');
      err.statusCode = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  let buf = Buffer.concat(chunks);
  const enc = String(req.headers['content-encoding'] || '').toLowerCase();
  if (enc === 'gzip') {
    try {
      buf = zlib.gunzipSync(buf, { maxOutputLength: MAX_BODY_BYTES * 2 });
    } catch (e) {
      const isTooLarge = e?.code === 'ERR_BUFFER_TOO_LARGE' || e instanceof RangeError;
      const err = new Error(isTooLarge ? '解压后请求体过大' : '无效的压缩请求体');
      err.statusCode = isTooLarge ? 413 : 400;
      err.code = isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_GZIP';
      throw err;
    }
  }
  const raw = buf.toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('请求体 JSON 格式无效');
    err.statusCode = 400;
    err.code = 'INVALID_JSON';
    throw err;
  }
}

function isAiAuthorized(req) {
  const aiKey = String(req.headers['x-ai-read-key'] || '').trim();
  if (TELEMETRY_AI_KEY && aiKey && aiKey.length === TELEMETRY_AI_KEY.length) {
    try {
      if (crypto.timingSafeEqual(Buffer.from(aiKey), Buffer.from(TELEMETRY_AI_KEY))) return true;
    } catch {}
  }
  const admin = getAuthUser(req);
  return Boolean(admin && admin.role === 'admin');
}

function createSessionToken(user, meta = {}) {
  const jti = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    db.prepare(
      `INSERT INTO user_sessions (user_id, jti, device_id, device_name, os_info, ip, country, city, revoked, last_active_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      user.id,
      jti,
      String(meta.deviceId || ''),
      String(meta.deviceName || 'Windows PC'),
      String(meta.osInfo || ''),
      String(meta.ip || ''),
      String(meta.country || '未知'),
      String(meta.city || ''),
      now,
      now
    );
  } catch {
    // non-fatal
  }
  return signToken({ uid: user.id, role: user.role, tv: Number(user.token_version || 1), jti });
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const decoded = verifyToken(token);
  if (!decoded?.uid || !decoded.jti) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.uid);
  if (!user || user.status !== 'active') return null;
  if (Number(decoded.tv) !== Number(user.token_version || 1)) {
    return null;
  }
  const sess = db
    .prepare('SELECT id, revoked, last_active_at FROM user_sessions WHERE jti = ? AND user_id = ?')
    .get(decoded.jti, user.id);
  if (!sess || sess.revoked) return null;
  const nowMs = Date.now();
  const lastActiveMs = sess.last_active_at ? Date.parse(sess.last_active_at) : 0;
  if (!Number.isFinite(lastActiveMs) || nowMs - lastActiveMs >= 60_000) {
    try {
      db.prepare('UPDATE user_sessions SET last_active_at = ? WHERE id = ?').run(new Date(nowMs).toISOString(), sess.id);
    } catch {
      // non-fatal
    }
  }
  user._jti = decoded.jti;
  return user;
}

function sanitizeUser(u) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
    status: u.status,
    avatarColor: u.avatar_color,
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
    lastLoginIp: u.last_login_ip,
    lastLoginCountry: u.last_login_country,
    lastLoginLocation: u.last_login_location,
    lastDeviceName: u.last_device_name,
  };
}

const AVATAR_COLORS = ['#2563EB', '#0EA5E9', '#7C3AED', '#059669', '#D97706', '#E11D48'];

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, traceparent, X-AI-Read-Key, Content-Encoding',
    });
    return res.end();
  }

  const reqStart = Date.now();
  const incomingTrace = parseTraceparent(req.headers['traceparent']);
  const traceId = incomingTrace?.traceId || createTraceId();
  const spanId = createSpanId();
  const traceHeader = formatTraceparent(traceId, spanId);
  res.setHeader('traceparent', traceHeader);

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  const method = req.method || 'GET';

  res.on('finish', () => {
    try {
      const durationMs = Date.now() - reqStart;
      if (p === '/api/v1/telemetry/ingest') return;
      const clientIp = getClientIp(req);
      const reqLen = Number(req.headers['content-length'] || 0);
      const resLen = Number(res.getHeader('content-length') || 512);
      if (p.startsWith('/api/v1/') && !p.startsWith('/api/v1/admin/')) {
        recordUserTraffic(db, {
          subjectKey: `ip:${clientIp}`,
          ip: clientIp,
          country: String(req.headers['cf-ipcountry'] || '未知'),
          apiRequests: 1,
          apiBytes: reqLen + resLen,
        });
      }
      if (res.statusCode >= 500 || durationMs > 3000) {
        telemetry.captureEvent({
          level: res.statusCode >= 500 ? 'ERROR' : 'WARN',
          trace_id: traceId,
          span_id: spanId,
          message:
            res.statusCode >= 500
              ? `HTTP ${res.statusCode} ${method} ${p}`
              : `Slow HTTP Request (${durationMs}ms) ${method} ${p}`,
          context: {
            http_method: method,
            http_path: p,
            http_status: res.statusCode,
            duration_ms: durationMs,
            client_ip: clientIp,
          },
        });
      }
    } catch {
      // zero intrusiveness
    }
  });

  try {
    // ============ AI GUARDIAN EDGE PROTECTION (Real-Time Ban, Honeypot, Flood Guard) ============
    const reqIp = getClientIp(req);
    const guardRes = guardian.inspectRequest(req, reqIp, p);
    if (guardRes.blocked) {
      return sendJson(res, guardRes.status || 403, {
        code: guardRes.code || 'SECURITY_BLOCKED',
        message: guardRes.message || '请求被安全策略拦截',
      });
    }

    // ============ PUBLIC ANALYTICS (PV/UV, DOWNLOADS) ============
    if (method === 'POST' && p === '/api/v1/analytics/visit') {
      const body = await readBody(req);
      const ip = getClientIp(req);
      const geo = getGeoFast(ip, req);
      recordWebVisit(db, {
        visitorId: body.visitorId || ip,
        ip,
        geo,
        path: body.path || '/',
        referrer: body.referrer || req.headers.referer || '',
        userAgent: req.headers['user-agent'] || '',
      });
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/v1/analytics/download') {
      const body = await readBody(req);
      const ip = getClientIp(req);
      const geo = getGeoFast(ip, req);
      const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024;
      const rawBytes = body.bytesSize === undefined || body.bytesSize === null ? 139690000 : Number(body.bytesSize);
      const clampedBytes = Number.isFinite(rawBytes)
        ? Math.min(MAX_DOWNLOAD_BYTES, Math.max(0, Math.floor(rawBytes)))
        : 0;
      recordDownloadEvent(db, {
        version: body.version || '1.9.0',
        fileName: body.fileName || 'JubaoDesk-Setup-1.9.0-x64.exe',
        bytesSize: clampedBytes,
        ip,
        geo,
        userAgent: req.headers['user-agent'] || '',
        referrer: body.referrer || req.headers.referer || '',
      });
      return sendJson(res, 200, { ok: true });
    }

    // ============ TELEMETRY INGEST & AI DIAGNOSTIC READ-ONLY APIs ============
    if (method === 'POST' && p === '/api/v1/telemetry/ingest') {
      const body = await readBody(req);
      const list = Array.isArray(body.events) ? body.events : body.event ? [body.event] : [];
      const result = ingestTelemetryEvents(db, list);
      return sendJson(res, 202, { ok: true, accepted: result.accepted });
    }

    if (p.startsWith('/internal/ai/')) {
      if (!isAiAuthorized(req)) {
        return sendJson(res, 403, { code: 'FORBIDDEN', message: '需要诊断 AI 只读密钥或总后台管理员权限' });
      }

      if (method === 'GET' && p === '/internal/ai/issues/top') {
        const limit = Number(url.searchParams.get('limit') || 20);
        const status = (url.searchParams.get('status') || 'open').trim();
        const issues = getTopAiIssues(db, limit, status);
        return sendJson(res, 200, { ok: true, count: issues.length, issues });
      }

      if (method === 'GET' && /^\/internal\/ai\/issues\/[a-zA-Z0-9_-]+\/context$/.test(p)) {
        const fp = p.split('/')[4];
        const ctx = getAiIssueContext(db, fp);
        if (!ctx) return sendJson(res, 404, { code: 'ISSUE_NOT_FOUND', message: '未找到该异常指纹' });
        return sendJson(res, 200, { ok: true, issue: ctx });
      }

      if (method === 'PUT' && /^\/internal\/ai\/issues\/[a-zA-Z0-9_-]+\/status$/.test(p)) {
        const fp = p.split('/')[4];
        const body = await readBody(req);
        const nextStatus = body.status === 'resolved' ? 'resolved' : 'open';
        db.prepare('UPDATE telemetry_issues SET status = ? WHERE fingerprint = ?').run(nextStatus, fp);
        return sendJson(res, 200, { ok: true, fingerprint: fp, status: nextStatus });
      }

      if (method === 'GET' && /^\/internal\/ai\/traces\/[a-fA-F0-9]+$/.test(p)) {
        const tid = p.split('/')[4].toLowerCase();
        const spans = getAiTrace(db, tid);
        return sendJson(res, 200, { ok: true, trace_id: tid, count: spans.length, spans });
      }

      return sendJson(res, 404, { code: 'NOT_FOUND', message: '诊断接口不存在' });
    }
    // Health & Version Check
    if (method === 'GET' && p === '/api/v1/health') {
      return sendJson(res, 200, { ok: true, freePlan: true, version: '1.9.0', time: new Date().toISOString() });
    }

    if (method === 'GET' && p === '/api/v1/version') {
      return sendJson(res, 200, {
        ok: true,
        latestVersion: '1.9.0',
        minSupportedVersion: '1.9.0',
        downloadUrl: process.env.PUBLIC_DOWNLOAD_URL || 'https://github.com/mileslingfeng-source/jubaodesk/releases/latest',
        releaseNotes: [
          '默认白蓝亮色主题，支持顶部栏一键切换黑夜主题并持久记忆',
          '接入 AnyMail Cloud v2.3 真邮箱验证码注册与找回密码全流程',
          '新增系统托盘后台驻留、开机自启、实时在线心跳与分组管理',
          '全链路安全加固：防撞库限流、改密自动吊销旧端会话、VP9 零残影渲染',
        ],
        publishedAt: '2026-12-17T05:00:00Z',
      });
    }

    // ============ AUTH (AnyMail Cloud v2.3 Security Standard) ============
    const checkOtpRateLimit = (email, purpose, ip) => {
      const nowMs = Date.now();
      const recentEmail = db
        .prepare('SELECT created_at FROM email_verifications WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1')
        .get(email, purpose);
      if (recentEmail && nowMs - new Date(recentEmail.created_at).getTime() < 60 * 1000) {
        const waitSec = Math.ceil((60 * 1000 - (nowMs - new Date(recentEmail.created_at).getTime())) / 1000);
        return { limited: true, message: `发送过于频繁，请 ${waitSec} 秒后再试`, waitSec };
      }
      const oneHourAgo = new Date(nowMs - 3600 * 1000).toISOString();
      const ipCount = db
        .prepare('SELECT COUNT(*) as c FROM email_verifications WHERE ip = ? AND created_at >= ?')
        .get(ip, oneHourAgo).c;
      if (ipCount >= 10) {
        return { limited: true, message: '当前网络请求验证码过于频繁，请 1 小时后再试', waitSec: 3600 };
      }
      return { limited: false };
    };

    const verifyOtpSecure = (email, purpose, rawCode) => {
      const row = db
        .prepare('SELECT * FROM email_verifications WHERE email = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1')
        .get(email, purpose);
      if (!row || new Date(row.expires_at).getTime() < Date.now()) {
        return { ok: false, message: '邮箱验证码无效或已过期，请重新获取' };
      }
      const expectedHash = hashOtp(email, purpose, rawCode);
      if (row.code_hash !== expectedHash) {
        const nextAttempts = Number(row.attempts || 0) + 1;
        if (nextAttempts >= 5) {
          db.prepare('UPDATE email_verifications SET attempts = ?, used = 1 WHERE id = ?').run(nextAttempts, row.id);
          return { ok: false, message: '验证码连续错误 5 次已失效，请重新获取' };
        }
        db.prepare('UPDATE email_verifications SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
        return { ok: false, message: `邮箱验证码错误（还可尝试 ${5 - nextAttempts} 次）` };
      }
      db.prepare('UPDATE email_verifications SET used = 1 WHERE id = ?').run(row.id);
      return { ok: true };
    };

    if (method === 'POST' && p === '/api/v1/auth/send-register-code') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { code: 'INVALID_EMAIL', message: '请输入有效的电子邮箱地址' });
      }
      const ip = getClientIp(req);
      if (guardian.isDisposableEmail(email)) {
        guardian.reportThreat(ip, 25, 'DISPOSABLE_EMAIL_BLOCKED', `拦截一次性垃圾邮箱注册: ${email.split('@')[1]}`, p, req.headers['user-agent'] || '');
        return sendJson(res, 400, { code: 'DISPOSABLE_EMAIL', message: '请使用常用真实电子邮箱（不支持临时/一次性邮箱）' });
      }
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        return sendJson(res, 409, { code: 'EMAIL_EXISTS', message: '该邮箱已被注册，请直接登录或找回密码' });
      }
      const globalOtpRl = guardian.checkGlobalOtpQuota();
      if (globalOtpRl.limited) {
        return sendJson(res, 429, { code: 'GLOBAL_OTP_BUSY', message: globalOtpRl.message, retryAfter: 60 });
      }
      const rl = checkOtpRateLimit(email, 'register', ip);
      if (rl.limited) {
        guardian.reportThreat(ip, 25, 'OTP_RATE_LIMIT', `注册验证码频控触发: ${email}`, p, req.headers['user-agent'] || '');
        return sendJson(res, 429, { code: 'RATE_LIMITED', message: rl.message, retryAfter: rl.waitSec });
      }

      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const now = new Date();
      const expires = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

      try {
        await sendVerificationEmailViaAnyMail(email, code, 'register');
      } catch (mailErr) {
        telemetry.captureException(mailErr instanceof Error ? mailErr : new Error(String(mailErr)), {
          hook: 'send-register-code',
          client_ip: ip,
        });
        return sendJson(res, 502, {
          code: 'MAIL_SEND_FAILED',
          message: '验证码邮件发送暂时异常，请稍后重试',
        });
      }

      // Invalidate any previous unused codes for this email/purpose and store SHA-256 hash only
      db.prepare("UPDATE email_verifications SET used = 1 WHERE email = ? AND purpose = 'register' AND used = 0").run(email);
      db.prepare(
        `INSERT INTO email_verifications (email, purpose, code_hash, code, attempts, ip, expires_at, used, created_at)
         VALUES (?, 'register', ?, '', 0, ?, ?, 0, ?)`
      ).run(email, hashOtp(email, 'register', code), ip, expires, now.toISOString());

      return sendJson(res, 200, { ok: true, message: '6 位邮箱验证码已发送，请查收邮件（10 分钟内有效）' });
    }

    if (method === 'POST' && p === '/api/v1/auth/register') {
      const body = await readBody(req);
      const username = String(body.username || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const emailCode = String(body.emailCode || body.code || '').trim();

      if (username.length < 2 || username.length > 32) {
        return sendJson(res, 400, { code: 'INVALID_USERNAME', message: '用户名长度需在 2–32 个字符之间' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { code: 'INVALID_EMAIL', message: '请输入有效的电子邮箱地址' });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { code: 'WEAK_PASSWORD', message: '密码长度至少需要 6 位' });
      }
      if (!/^\d{6}$/.test(emailCode)) {
        return sendJson(res, 400, { code: 'EMAIL_CODE_REQUIRED', message: '请输入 6 位邮箱验证码' });
      }

      const ip = getClientIp(req);
      if (guardian.isDisposableEmail(email)) {
        return sendJson(res, 400, { code: 'DISPOSABLE_EMAIL', message: '请使用常用真实电子邮箱（不支持临时/一次性邮箱）' });
      }
      const dailyRegRl = guardian.checkDailyRegistrationQuota(ip);
      if (dailyRegRl.limited) {
        return sendJson(res, 429, { code: 'REG_DAILY_LIMIT', message: dailyRegRl.message });
      }

      const dup = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
      if (dup) {
        return sendJson(res, 409, { code: 'USER_EXISTS', message: '该用户名或邮箱已被注册' });
      }

      const otpCheck = verifyOtpSecure(email, 'register', emailCode);
      if (!otpCheck.ok) {
        return sendJson(res, 400, { code: 'INVALID_EMAIL_CODE', message: otpCheck.message });
      }

      const { hash, salt } = hashPassword(password);
      const now = new Date().toISOString();
      const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
      const geo = getGeoFast(ip, req);
      const location = [geo.region, geo.city].filter(Boolean).join(' · ') || geo.country;

      let ins;
      try {
        ins = db
          .prepare(
            `INSERT INTO users (username, email, password_hash, salt, role, status, avatar_color, created_at, last_login_at, last_login_ip, last_login_country, last_login_location, last_device_name)
             VALUES (?, ?, ?, ?, 'user', 'active', ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            username,
            email,
            hash,
            salt,
            color,
            now,
            now,
            ip,
            geo.country,
            location,
            String(body.deviceName || 'Windows PC')
          );
      } catch (dbErr) {
        if (/UNIQUE constraint/i.test(String(dbErr?.message || ''))) {
          return sendJson(res, 409, { code: 'USER_EXISTS', message: '该用户名或邮箱已被注册' });
        }
        throw dbErr;
      }

      const uid = Number(ins.lastInsertRowid);
      db.prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)').run(uid, '我的电脑', now);
      db.prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)').run(uid, '常用设备', now);

      db.prepare(
        `INSERT INTO login_logs (user_id, username, email, ip, country, region, city, isp, device_id, device_name, os_info, user_agent, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'register_login', ?)`
      ).run(
        uid,
        username,
        email,
        ip,
        geo.country,
        geo.region,
        geo.city,
        geo.isp,
        String(body.deviceId || ''),
        String(body.deviceName || ''),
        String(body.osInfo || ''),
        String(req.headers['user-agent'] || ''),
        now
      );

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
      const token = createSessionToken(user, {
        deviceId: body.deviceId,
        deviceName: body.deviceName || 'Windows PC',
        osInfo: body.osInfo,
        ip,
        country: geo.country,
        city: geo.city,
      });
      return sendJson(res, 201, { token, user: sanitizeUser(user) });
    }

    if (method === 'POST' && p === '/api/v1/auth/login') {
      const body = await readBody(req);
      const account = String(body.account || body.username || body.email || '').trim();
      const password = String(body.password || '');
      const ip = getClientIp(req);
      const loginRl = checkLoginRateLimit(ip, account);
      if (loginRl.limited) {
        guardian.reportThreat(ip, 45, 'BRUTE_FORCE_LOCKOUT', `账号登录爆破触发锁定: ${account || 'unknown'}`, p, req.headers['user-agent'] || '');
        return sendJson(res, 429, {
          code: 'LOGIN_RATE_LIMITED',
          message: `登录失败次数过多，请 ${Math.ceil(loginRl.retryAfter / 60)} 分钟后再试`,
          retryAfter: loginRl.retryAfter,
        });
      }
      const geo = getGeoFast(ip, req);
      const location = [geo.region, geo.city].filter(Boolean).join(' · ') || geo.country;
      const now = new Date().toISOString();

      const user = db
        .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
        .get(account, account.toLowerCase());

      if (!user || !verifyPassword(password, user.password_hash, user.salt)) {
        recordLoginFailure(ip, account);
        guardian.reportThreat(ip, 10, 'LOGIN_FAILED', `登录密码错误: ${account || 'unknown'}`, p, req.headers['user-agent'] || '');
        db.prepare(
          `INSERT INTO login_logs (user_id, username, email, ip, country, region, city, isp, device_id, device_name, os_info, user_agent, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?)`
        ).run(
          user?.id || null,
          account || 'unknown',
          user?.email || '',
          ip,
          geo.country,
          geo.region,
          geo.city,
          geo.isp,
          String(body.deviceId || ''),
          String(body.deviceName || ''),
          String(body.osInfo || ''),
          String(req.headers['user-agent'] || ''),
          now
        );
        return sendJson(res, 401, { code: 'INVALID_CREDENTIALS', message: '账号或密码错误' });
      }

      clearLoginFailure(ip, account);

      if (user.status !== 'active') {
        return sendJson(res, 403, { code: 'ACCOUNT_DISABLED', message: '该账号已被管理员停用' });
      }

      db.prepare(
        `UPDATE users SET last_login_at = ?, last_login_ip = ?, last_login_country = ?, last_login_location = ?, last_device_name = ? WHERE id = ?`
      ).run(now, ip, geo.country, location, String(body.deviceName || user.last_device_name || ''), user.id);

      db.prepare(
        `INSERT INTO login_logs (user_id, username, email, ip, country, region, city, isp, device_id, device_name, os_info, user_agent, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'success', ?)`
      ).run(
        user.id,
        user.username,
        user.email,
        ip,
        geo.country,
        geo.region,
        geo.city,
        geo.isp,
        String(body.deviceId || ''),
        String(body.deviceName || ''),
        String(body.osInfo || ''),
        String(req.headers['user-agent'] || ''),
        now
      );

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      const token = createSessionToken(updated, {
        deviceId: body.deviceId,
        deviceName: body.deviceName || updated.last_device_name || 'Windows PC',
        osInfo: body.osInfo,
        ip,
        country: geo.country,
        city: geo.city,
      });
      return sendJson(res, 200, { token, user: sanitizeUser(updated) });
    }

    if (method === 'POST' && p === '/api/v1/auth/forgot-password') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { code: 'INVALID_EMAIL', message: '请输入有效的电子邮箱地址' });
      }
      const ip = getClientIp(req);
      const globalOtpRl = guardian.checkGlobalOtpQuota();
      if (globalOtpRl.limited) {
        return sendJson(res, 429, { code: 'GLOBAL_OTP_BUSY', message: globalOtpRl.message, retryAfter: 60 });
      }
      const rl = checkOtpRateLimit(email, 'reset', ip);
      if (rl.limited) {
        guardian.reportThreat(ip, 20, 'RESET_OTP_FLOOD', `找回密码频控触发: ${email}`, p, req.headers['user-agent'] || '');
        return sendJson(res, 429, { code: 'RATE_LIMITED', message: rl.message, retryAfter: rl.waitSec });
      }
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!user) {
        // Return identical 200 response to prevent account/email enumeration
        return sendJson(res, 200, {
          ok: true,
          message: '若该邮箱已注册，6 位重置验证码将发送至您的收件箱（10 分钟内有效）',
        });
      }

      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const now = new Date();
      const expires = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

      try {
        await sendVerificationEmailViaAnyMail(email, code, 'reset');
      } catch (mailErr) {
        telemetry.captureException(mailErr instanceof Error ? mailErr : new Error(String(mailErr)), {
          hook: 'forgot-password',
          client_ip: ip,
        });
        return sendJson(res, 502, {
          code: 'MAIL_SEND_FAILED',
          message: '重置邮件发送暂时异常，请稍后重试',
        });
      }

      db.prepare("UPDATE email_verifications SET used = 1 WHERE email = ? AND purpose = 'reset' AND used = 0").run(email);
      db.prepare(
        `INSERT INTO email_verifications (email, purpose, code_hash, code, attempts, ip, expires_at, used, created_at)
         VALUES (?, 'reset', ?, '', 0, ?, ?, 0, ?)`
      ).run(email, hashOtp(email, 'reset', code), ip, expires, now.toISOString());

      return sendJson(res, 200, {
        ok: true,
        message: '若该邮箱已注册，6 位重置验证码将发送至您的收件箱（10 分钟内有效）',
      });
    }

    if (method === 'POST' && p === '/api/v1/auth/reset-password') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return sendJson(res, 400, { code: 'WEAK_PASSWORD', message: '新密码至少需要 6 位' });
      }
      const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (!user) {
        return sendJson(res, 400, { code: 'INVALID_CODE', message: '邮箱验证码无效或已过期，请重新获取' });
      }
      const otpCheck = verifyOtpSecure(email, 'reset', code);
      if (!otpCheck.ok) {
        return sendJson(res, 400, { code: 'INVALID_CODE', message: '邮箱验证码无效或已过期，请重新获取' });
      }
      const { hash, salt } = hashPassword(newPassword);
      db.prepare('UPDATE users SET password_hash = ?, salt = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(
        hash,
        salt,
        user.id
      );
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(user.id);
      return sendJson(res, 200, { ok: true, message: '密码已成功重置，请使用新密码登录' });
    }

    if (method === 'POST' && p === '/api/v1/auth/logout') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ? AND user_id = ?').run(user._jti, user.id);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && p === '/api/v1/auth/me') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const page = Math.max(1, Number(url.searchParams.get('page') || 1));
      const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize') || 10)));
      const statusFilter = (url.searchParams.get('status') || 'all').trim();
      const offset = (page - 1) * pageSize;

      let where = 'WHERE user_id = ?';
      const params = [user.id];
      if (statusFilter === 'success') {
        where += " AND status != 'failed'";
      } else if (statusFilter === 'failed') {
        where += " AND status = 'failed'";
      }

      const total = db.prepare(`SELECT COUNT(*) as c FROM login_logs ${where}`).get(...params).c;
      const recentLogins = db
        .prepare(
          `SELECT id, ip, country, region, city, isp, device_name, os_info, status, created_at
           FROM login_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, offset);

      return sendJson(res, 200, {
        user: sanitizeUser(user),
        recentLogins,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    }

    if (method === 'POST' && p === '/api/v1/auth/change-password') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const body = await readBody(req);
      if (!verifyPassword(String(body.oldPassword || ''), user.password_hash, user.salt)) {
        return sendJson(res, 400, { code: 'WRONG_PASSWORD', message: '原密码不正确' });
      }
      const nextPwd = String(body.newPassword || '');
      if (nextPwd.length < 6) {
        return sendJson(res, 400, { code: 'WEAK_PASSWORD', message: '新密码至少需要 6 位' });
      }
      const { hash, salt } = hashPassword(nextPwd);
      const nextTv = Number(user.token_version || 1) + 1;
      db.prepare('UPDATE users SET password_hash = ?, salt = ?, token_version = ? WHERE id = ?').run(hash, salt, nextTv, user.id);
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(user.id);
      const refreshedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      const nextToken = createSessionToken(refreshedUser, {
        deviceName: refreshedUser.last_device_name || '当前设备',
        ip: getClientIp(req),
      });
      return sendJson(res, 200, { ok: true, token: nextToken, message: '登录密码已修改，其他设备会话已自动下线' });
    }

    if (method === 'GET' && p === '/api/v1/auth/sessions') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const rows = db
        .prepare(
          `SELECT id, jti, device_id, device_name, os_info, ip, country, city, last_active_at, created_at
           FROM user_sessions
           WHERE user_id = ? AND revoked = 0
           ORDER BY last_active_at DESC
           LIMIT 30`
        )
        .all(user.id);
      return sendJson(res, 200, {
        sessions: rows.map((r) => ({
          id: r.id,
          deviceId: r.device_id || '',
          deviceName: r.device_name || '未知设备',
          osInfo: r.os_info || '',
          ip: r.ip || '',
          country: r.country || '未知',
          city: r.city || '',
          lastActiveAt: r.last_active_at,
          createdAt: r.created_at,
          isCurrent: Boolean(user._jti && r.jti === user._jti),
        })),
      });
    }

    if (method === 'DELETE' && /^\/api\/v1\/auth\/sessions\/\d+$/.test(p)) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const sid = Number(p.split('/').pop());
      const target = db.prepare('SELECT id, jti FROM user_sessions WHERE id = ? AND user_id = ?').get(sid, user.id);
      if (!target) return sendJson(res, 404, { code: 'NOT_FOUND', message: '会话不存在' });
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE id = ? AND user_id = ?').run(sid, user.id);
      return sendJson(res, 200, { ok: true, revokedSelf: Boolean(user._jti && target.jti === user._jti) });
    }

    // ============ GROUPS & DEVICES ============
    if (method === 'GET' && p === '/api/v1/groups') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const groups = db.prepare('SELECT id, name, created_at FROM device_groups WHERE user_id = ? ORDER BY id ASC').all(user.id);
      return sendJson(res, 200, { groups });
    }

    if (method === 'POST' && p === '/api/v1/groups') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { code: 'INVALID_NAME', message: '分组名称不能为空' });
      const dup = db.prepare('SELECT id FROM device_groups WHERE user_id = ? AND name = ?').get(user.id, name);
      if (dup) return sendJson(res, 409, { code: 'GROUP_EXISTS', message: '已存在同名分组' });
      const now = new Date().toISOString();
      const ins = db.prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)').run(user.id, name, now);
      return sendJson(res, 201, { id: Number(ins.lastInsertRowid), name, created_at: now });
    }

    if (method === 'PUT' && /^\/api\/v1\/groups\/\d+$/.test(p)) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const id = Number(p.split('/').pop());
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { code: 'INVALID_NAME', message: '分组名称不能为空' });
      const existing = db.prepare('SELECT id FROM device_groups WHERE id = ? AND user_id = ?').get(id, user.id);
      if (!existing) return sendJson(res, 404, { code: 'NOT_FOUND', message: '分组不存在' });
      const dup = db.prepare('SELECT id FROM device_groups WHERE user_id = ? AND name = ? AND id != ?').get(user.id, name, id);
      if (dup) return sendJson(res, 409, { code: 'GROUP_EXISTS', message: '已存在同名分组' });
      db.prepare('UPDATE device_groups SET name = ? WHERE id = ? AND user_id = ?').run(name, id, user.id);
      return sendJson(res, 200, { ok: true, id, name });
    }

    if (method === 'DELETE' && /^\/api\/v1\/groups\/\d+$/.test(p)) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const id = Number(p.split('/').pop());
      const existing = db.prepare('SELECT id FROM device_groups WHERE id = ? AND user_id = ?').get(id, user.id);
      if (!existing) return sendJson(res, 404, { code: 'NOT_FOUND', message: '分组不存在' });
      db.prepare('UPDATE devices SET group_id = NULL WHERE group_id = ? AND user_id = ?').run(id, user.id);
      db.prepare('DELETE FROM device_groups WHERE id = ? AND user_id = ?').run(id, user.id);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/v1/devices/heartbeat') {
      const body = await readBody(req);
      const remoteId = String(body.remoteId || body.deviceId || '').replace(/\D/g, '');
      if (remoteId.length < 6) {
        return sendJson(res, 400, { code: 'INVALID_DEVICE_ID', message: '无效设备 ID' });
      }
      const now = new Date().toISOString();
      const hostname = String(body.hostname || '').trim();
      const osName = String(body.osName || '').trim();
      const hasExplicitType = body.deviceType !== undefined && String(body.deviceType).trim() !== '';
      const deviceType = normalizeDeviceType(body.deviceType, osName);
      const shouldUpdateType = hasExplicitType || osName !== '' ? 1 : 0;
      const passwordHash = String(body.passwordHash || '').trim();
      const hostSecret = String(body.hostSecret || '').trim();
      const hostSecretHash = hostSecret.length >= 16 ? crypto.createHash('sha256').update(hostSecret).digest('hex') : '';
      const existingHashRow = db
        .prepare('SELECT host_secret_hash FROM device_auth_hashes WHERE remote_id = ?')
        .get(remoteId);
      const authedUser = getAuthUser(req);
      const ownsDevice = authedUser
        ? Boolean(db.prepare('SELECT id FROM devices WHERE user_id = ? AND remote_id = ?').get(authedUser.id, remoteId))
        : false;
      let secretMatched = false;
      if (existingHashRow?.host_secret_hash && hostSecretHash) {
        const a = Buffer.from(existingHashRow.host_secret_hash, 'utf8');
        const b = Buffer.from(hostSecretHash, 'utf8');
        secretMatched = a.length === b.length && crypto.timingSafeEqual(a, b);
      }
      if (existingHashRow?.host_secret_hash && !secretMatched && !ownsDevice) {
        return sendJson(res, 403, { code: 'FORBIDDEN', message: '设备密钥校验失败' });
      }
      const ip = getClientIp(req);
      const geo = getGeoFast(ip, req);
      recordInstallHeartbeat(db, {
        deviceId: remoteId,
        hostname,
        osName: osName || (deviceType === 'android' ? 'Android' : deviceType === 'ios' ? 'iOS' : 'Windows'),
        appVersion: String(body.version || '1.9.0'),
        ip,
        geo,
      });
      if (/^[a-f0-9]{64}$/i.test(passwordHash)) {
        db.prepare(
          `INSERT INTO device_auth_hashes (remote_id, pwd_hash, host_secret_hash, device_type, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(remote_id) DO UPDATE SET
             pwd_hash = excluded.pwd_hash,
             host_secret_hash = CASE WHEN excluded.host_secret_hash != '' THEN excluded.host_secret_hash ELSE device_auth_hashes.host_secret_hash END,
             device_type = CASE WHEN ? = 1 THEN excluded.device_type ELSE device_auth_hashes.device_type END,
             updated_at = excluded.updated_at`
        ).run(remoteId, passwordHash.toLowerCase(), hostSecretHash, deviceType, now, shouldUpdateType);
      } else if (existingHashRow && shouldUpdateType === 1) {
        db.prepare('UPDATE device_auth_hashes SET device_type = ?, updated_at = ? WHERE remote_id = ?').run(
          deviceType,
          now,
          remoteId
        );
      }
      db.prepare(
        `UPDATE devices
         SET is_online = 1,
             last_seen_at = ?,
             hostname = CASE WHEN ? != '' THEN ? ELSE hostname END,
             os_name = CASE WHEN ? != '' THEN ? ELSE os_name END,
             device_type = CASE WHEN ? = 1 THEN ? ELSE device_type END
         WHERE remote_id = ?`
      ).run(now, hostname, hostname, osName, osName, shouldUpdateType, deviceType, remoteId);
      return sendJson(res, 200, { ok: true, time: now, deviceType });
    }

    // Pre-connect password verification (rate-limited + constant-time compare, validates BEFORE opening remote viewer)
    if (method === 'POST' && p === '/api/v1/devices/verify-password') {
      const body = await readBody(req);
      const remoteId = String(body.remoteId || body.targetDeviceId || '').replace(/\D/g, '');
      const passwordHash = String(body.passwordHash || '').trim().toLowerCase();
      const reqMode = String(body.mode || 'desktop');
      if (remoteId.length < 6 || !/^[a-f0-9]{64}$/.test(passwordHash)) {
        return sendJson(res, 400, { ok: false, verified: false, message: '请输入有效的设备 ID 与访问密码' });
      }
      const ip = getClientIp(req);
      const rl = checkVerifyRateLimit(ip, remoteId);
      if (rl.limited) {
        guardian.reportThreat(
          ip,
          45,
          'VERIFY_BRUTE_FORCE',
          `Remote password brute-force blocked for target ${remoteId}`,
          p,
          req.headers['user-agent'] || ''
        );
        return sendJson(res, 429, {
          ok: false,
          verified: false,
          code: 'VERIFY_RATE_LIMITED',
          message: `密码尝试次数过多，请 ${Math.ceil(rl.retryAfter / 60)} 分钟后再试`,
          retryAfter: rl.retryAfter,
        });
      }
      const row = db.prepare('SELECT pwd_hash, device_type FROM device_auth_hashes WHERE remote_id = ?').get(remoteId);
      if (!row) {
        return sendJson(res, 200, {
          ok: true,
          verified: null,
          hostOnline: isHostWsOnline(remoteId),
          targetType: 'windows',
        });
      }
      const a = Buffer.from(row.pwd_hash, 'utf8');
      const b = Buffer.from(passwordHash, 'utf8');
      const matched = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!matched) {
        recordVerifyFailure(ip, remoteId);
        guardian.reportThreat(
          ip,
          15,
          'VERIFY_PASSWORD_FAIL',
          `Remote password mismatch for target ${remoteId}`,
          p,
          req.headers['user-agent'] || ''
        );
        return sendJson(res, 200, {
          ok: true,
          verified: false,
          code: 'PASSWORD_MISMATCH',
          message: '访问密码错误，请核对对方密码后重试',
        });
      }
      clearVerifyFailure(ip, remoteId);
      const sessionTicket = issueMobileSessionTicket(remoteId, reqMode);
      return sendJson(res, 200, {
        ok: true,
        verified: true,
        sessionTicket,
        hostOnline: isHostWsOnline(remoteId),
        targetType: normalizeDeviceType(row.device_type),
      });
    }

    if (method === 'GET' && p === '/api/v1/devices') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      refreshStaleDevicesOffline();
      const page = Math.max(1, Number(url.searchParams.get('page') || 1));
      const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 10)));
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const filter = (url.searchParams.get('filter') || 'all').trim();
      const groupFilter = (url.searchParams.get('group') || 'all').trim();

      let where = 'WHERE d.user_id = ?';
      const params = [user.id];
      if (filter === 'online') where += ' AND d.is_online = 1';
      else if (filter === 'quick') where += " AND d.has_quick_access = 1 AND d.quick_password_enc != ''";
      if (groupFilter !== 'all') {
        where += ' AND g.name = ?';
        params.push(groupFilter);
      }
      if (q) {
        where += ' AND (LOWER(d.name) LIKE ? OR d.remote_id LIKE ? OR LOWER(COALESCE(g.name, \'\')) LIKE ?)';
        const like = `%${q}%`;
        params.push(like, `%${q.replace(/\s+/g, '')}%`, like);
      }

      const total = db
        .prepare(`SELECT COUNT(*) as c FROM devices d LEFT JOIN device_groups g ON d.group_id = g.id ${where}`)
        .get(...params).c;

      const offset = (page - 1) * pageSize;
      const rows = db
        .prepare(
          `SELECT d.*, g.name as group_name
           FROM devices d
           LEFT JOIN device_groups g ON d.group_id = g.id
           ${where}
           ORDER BY d.is_favorite DESC, d.is_online DESC, d.id DESC
           LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, offset);
      const devices = rows.map((r) => {
        const wsLive = isHostWsOnline(r.remote_id);
        return {
          id: r.id,
          groupId: r.group_id,
          groupName: r.group_name || '未分组',
          name: r.name,
          remoteId: r.remote_id,
          quickPassword: decryptText(r.quick_password_enc),
          hasQuickAccess: Boolean(r.has_quick_access && r.quick_password_enc),
          isFavorite: Boolean(r.is_favorite),
          description: r.description || '',
          osName: r.os_name || 'Windows',
          deviceType: r.device_type || 'windows',
          hostname: r.hostname || '',
          isOnline: Boolean(r.is_online) || wsLive,
          mobileReady: wsLive,
          lastSeenAt: r.last_seen_at,
          createdAt: r.created_at,
        };
      });
      const groups = db.prepare('SELECT id, name FROM device_groups WHERE user_id = ? ORDER BY id ASC').all(user.id);
      return sendJson(res, 200, {
        devices,
        groups,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    }

    if (method === 'POST' && p === '/api/v1/devices') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      const remoteId = String(body.remoteId || '').replace(/\D/g, '');
      if (!name || remoteId.length < 6) {
        return sendJson(res, 400, { code: 'INVALID_DEVICE', message: '请填写设备名称与有效的设备 ID' });
      }
      let groupId = body.groupId ? Number(body.groupId) : null;
      if (groupId !== null) {
        const ownedGroup = db
          .prepare('SELECT id FROM device_groups WHERE id = ? AND user_id = ?')
          .get(groupId, user.id);
        if (!ownedGroup) {
          return sendJson(res, 400, { code: 'INVALID_GROUP', message: '所选分组不存在' });
        }
      }
      if (!groupId && body.groupName) {
        const gName = String(body.groupName).trim();
        const existingG = db.prepare('SELECT id FROM device_groups WHERE user_id = ? AND name = ?').get(user.id, gName);
        if (existingG) {
          groupId = existingG.id;
        } else {
          const insG = db
            .prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)')
            .run(user.id, gName, new Date().toISOString());
          groupId = Number(insG.lastInsertRowid);
        }
      }
      const pwd = String(body.quickPassword || '').trim();
      const osNameInput = String(body.osName || '').trim();
      const hasExplicitType = body.deviceType !== undefined && String(body.deviceType).trim() !== '';
      const deviceType = normalizeDeviceType(body.deviceType, osNameInput);
      const shouldUpdateType = hasExplicitType || osNameInput !== '' ? 1 : 0;
      const now = new Date().toISOString();
      const existing = db.prepare('SELECT * FROM devices WHERE user_id = ? AND remote_id = ?').get(user.id, remoteId);
      if (existing) {
        const nextGroupId = groupId !== null ? groupId : existing.group_id;
        const nextPwdEnc = body.quickPassword !== undefined ? (pwd ? encryptText(pwd) : '') : existing.quick_password_enc;
        const nextHasQuick = body.quickPassword !== undefined ? (pwd ? 1 : 0) : existing.has_quick_access;
        const nextDesc = body.description !== undefined ? String(body.description || '') : existing.description;
        db.prepare(
          `UPDATE devices
           SET name = ?, group_id = ?, quick_password_enc = ?, has_quick_access = ?, description = ?,
               os_name = CASE WHEN ? != '' THEN ? ELSE os_name END,
               device_type = CASE WHEN ? = 1 THEN ? ELSE device_type END,
               hostname = CASE WHEN ? != '' THEN ? ELSE hostname END
           WHERE id = ? AND user_id = ?`
        ).run(
          name,
          nextGroupId,
          nextPwdEnc,
          nextHasQuick,
          nextDesc,
          osNameInput,
          osNameInput,
          shouldUpdateType,
          deviceType,
          String(body.hostname || ''),
          String(body.hostname || ''),
          existing.id,
          user.id
        );
        return sendJson(res, 200, { ok: true, id: existing.id, upserted: true, message: '该设备已存在，已同步更新信息' });
      }

      const initialOnline = isHostWsOnline(remoteId) ? 1 : 0;
      const ins = db
        .prepare(
          `INSERT INTO devices (user_id, group_id, name, remote_id, quick_password_enc, has_quick_access, description, os_name, device_type, hostname, is_online, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          user.id,
          groupId,
          name,
          remoteId,
          pwd ? encryptText(pwd) : '',
          pwd ? 1 : 0,
          String(body.description || ''),
          osNameInput || (deviceType === 'android' ? 'Android' : deviceType === 'ios' ? 'iOS' : 'Windows'),
          deviceType,
          String(body.hostname || name),
          initialOnline,
          now,
          now
        );
      return sendJson(res, 201, { ok: true, id: Number(ins.lastInsertRowid), message: '设备已添加' });
    }

    // Multi-device auto-register & lossless self-sync (same account across multiple PCs)
    if (method === 'POST' && p === '/api/v1/devices/sync-self') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const body = await readBody(req);
      const remoteId = String(body.remoteId || body.deviceId || '').replace(/\D/g, '');
      if (remoteId.length < 6) {
        return sendJson(res, 400, { code: 'INVALID_DEVICE_ID', message: '无效本机设备 ID' });
      }
      const hostname = String(body.hostname || '').trim() || `设备 ${remoteId.slice(-4)}`;
      const osName = String(body.osName || '').trim();
      const deviceType = normalizeDeviceType(body.deviceType, osName);
      const effectiveOsName = osName || (deviceType === 'android' ? 'Android' : deviceType === 'ios' ? 'iOS' : 'Windows');
      const syncQuickPassword = Boolean(body.syncQuickPassword);
      const quickPassword = String(body.quickPassword || '').trim();
      const now = new Date().toISOString();

      const existing = db.prepare('SELECT * FROM devices WHERE user_id = ? AND remote_id = ?').get(user.id, remoteId);
      if (existing) {
        // Never overwrite user's custom alias, group, or description on auto-sync
        const nextPwdEnc = syncQuickPassword
          ? quickPassword
            ? encryptText(quickPassword)
            : ''
          : existing.quick_password_enc;
        const nextHasQuick = syncQuickPassword ? (quickPassword ? 1 : 0) : existing.has_quick_access;
        db.prepare(
          `UPDATE devices
           SET hostname = ?, os_name = ?, device_type = ?, is_online = 1, last_seen_at = ?,
               quick_password_enc = ?, has_quick_access = ?
           WHERE id = ? AND user_id = ?`
        ).run(hostname, effectiveOsName, deviceType, now, nextPwdEnc, nextHasQuick, existing.id, user.id);
        return sendJson(res, 200, { ok: true, id: existing.id, action: 'updated', deviceType });
      }

      let defaultGroup = db
        .prepare('SELECT id FROM device_groups WHERE user_id = ? ORDER BY id ASC LIMIT 1')
        .get(user.id);
      if (!defaultGroup) {
        const gIns = db
          .prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)')
          .run(user.id, '我的电脑', now);
        defaultGroup = { id: Number(gIns.lastInsertRowid) };
      }

      const ins = db
        .prepare(
          `INSERT INTO devices (user_id, group_id, name, remote_id, quick_password_enc, has_quick_access, description, os_name, device_type, hostname, is_online, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, 1, ?, ?)`
        )
        .run(
          user.id,
          defaultGroup.id,
          hostname,
          remoteId,
          quickPassword ? encryptText(quickPassword) : '',
          quickPassword ? 1 : 0,
          effectiveOsName,
          deviceType,
          hostname,
          now,
          now
        );
      return sendJson(res, 201, { ok: true, id: Number(ins.lastInsertRowid), action: 'registered', deviceType });
    }

    // Lossless merge of guest local devices on login (never overwrites existing cloud entries)
    if (method === 'POST' && p === '/api/v1/devices/merge-local') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const body = await readBody(req);
      const list = Array.isArray(body.devices) ? body.devices.slice(0, 100) : [];
      const now = new Date().toISOString();
      let merged = 0;
      for (const item of list) {
        const remoteId = String(item?.remoteId || '').replace(/\D/g, '');
        const name = String(item?.name || '').trim();
        if (remoteId.length < 6 || !name) continue;
        const exists = db.prepare('SELECT id FROM devices WHERE user_id = ? AND remote_id = ?').get(user.id, remoteId);
        if (exists) continue;
        let groupId = null;
        const gName = String(item?.groupName || '我的电脑').trim();
        if (gName) {
          const existingG = db.prepare('SELECT id FROM device_groups WHERE user_id = ? AND name = ?').get(user.id, gName);
          if (existingG) {
            groupId = existingG.id;
          } else {
            const insG = db.prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)').run(user.id, gName, now);
            groupId = Number(insG.lastInsertRowid);
          }
        }
        const pwd = String(item?.quickPassword || '').trim();
        const itemOs = String(item?.osName || '').trim();
        const itemType = normalizeDeviceType(item?.deviceType, itemOs);
        const initialOnline = isHostWsOnline(remoteId) ? 1 : 0;
        db.prepare(
          `INSERT INTO devices (user_id, group_id, name, remote_id, quick_password_enc, has_quick_access, description, os_name, device_type, hostname, is_online, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          user.id,
          groupId,
          name,
          remoteId,
          pwd ? encryptText(pwd) : '',
          pwd ? 1 : 0,
          String(item?.description || ''),
          itemOs || (itemType === 'android' ? 'Android' : itemType === 'ios' ? 'iOS' : 'Windows'),
          itemType,
          name,
          initialOnline,
          now,
          now
        );
        merged += 1;
      }
      return sendJson(res, 200, { ok: true, merged });
    }

    if (method === 'PUT' && /^\/api\/v1\/devices\/\d+$/.test(p)) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const id = Number(p.split('/').pop());
      const existing = db.prepare('SELECT * FROM devices WHERE id = ? AND user_id = ?').get(id, user.id);
      if (!existing) return sendJson(res, 404, { code: 'NOT_FOUND', message: '设备不存在' });
      const body = await readBody(req);
      const name = String(body.name ?? existing.name).trim();
      if (!name) {
        return sendJson(res, 400, { code: 'INVALID_DEVICE', message: '设备名称不能为空' });
      }
      let groupId = existing.group_id;
      if (body.groupId !== undefined) {
        groupId = body.groupId ? Number(body.groupId) : null;
        if (groupId !== null) {
          const ownedGroup = db
            .prepare('SELECT id FROM device_groups WHERE id = ? AND user_id = ?')
            .get(groupId, user.id);
          if (!ownedGroup) {
            return sendJson(res, 400, { code: 'INVALID_GROUP', message: '所选分组不存在' });
          }
        }
      } else if (body.groupName !== undefined) {
        const gName = String(body.groupName || '').trim();
        if (!gName) {
          groupId = null;
        } else {
          const existingG = db.prepare('SELECT id FROM device_groups WHERE user_id = ? AND name = ?').get(user.id, gName);
          if (existingG) {
            groupId = existingG.id;
          } else {
            const insG = db
              .prepare('INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)')
              .run(user.id, gName, new Date().toISOString());
            groupId = Number(insG.lastInsertRowid);
          }
        }
      }
      const desc = String(body.description ?? existing.description);
      const isFavorite = body.isFavorite !== undefined ? (body.isFavorite ? 1 : 0) : Number(existing.is_favorite || 0);
      let encPwd = existing.quick_password_enc;
      let hasQuick = existing.has_quick_access;
      if (body.quickPassword !== undefined) {
        const pwd = String(body.quickPassword || '').trim();
        encPwd = pwd ? encryptText(pwd) : '';
        hasQuick = pwd ? 1 : 0;
      }
      db.prepare(
        `UPDATE devices SET name = ?, group_id = ?, quick_password_enc = ?, has_quick_access = ?, is_favorite = ?, description = ? WHERE id = ? AND user_id = ?`
      ).run(name, groupId, encPwd, hasQuick, isFavorite, desc, id, user.id);
      return sendJson(res, 200, { ok: true, isFavorite: Boolean(isFavorite) });
    }

    if (method === 'POST' && p === '/api/v1/devices/batch') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const body = await readBody(req);
      const action = String(body.action || '');
      const ids = Array.isArray(body.ids)
        ? body.ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100)
        : [];
      if (ids.length === 0) {
        return sendJson(res, 400, { code: 'INVALID_IDS', message: '请先选择要操作的设备' });
      }
      const placeholders = ids.map(() => '?').join(',');
      if (action === 'delete') {
        const resDel = db
          .prepare(`DELETE FROM devices WHERE user_id = ? AND id IN (${placeholders})`)
          .run(user.id, ...ids);
        return sendJson(res, 200, { ok: true, affected: Number(resDel.changes || 0), message: `已删除 ${resDel.changes || 0} 台设备` });
      }
      if (action === 'move_group') {
        let groupId = body.groupId ? Number(body.groupId) : null;
        if (groupId !== null) {
          const ownedGroup = db
            .prepare('SELECT id FROM device_groups WHERE id = ? AND user_id = ?')
            .get(groupId, user.id);
          if (!ownedGroup) {
            return sendJson(res, 400, { code: 'INVALID_GROUP', message: '所选分组不存在' });
          }
        }
        if (!groupId && body.groupName) {
          const g = db.prepare('SELECT id FROM device_groups WHERE user_id = ? AND name = ?').get(user.id, String(body.groupName).trim());
          if (g) groupId = g.id;
        }
        const resUpd = db
          .prepare(`UPDATE devices SET group_id = ? WHERE user_id = ? AND id IN (${placeholders})`)
          .run(groupId, user.id, ...ids);
        return sendJson(res, 200, { ok: true, affected: Number(resUpd.changes || 0), message: `已移动 ${resUpd.changes || 0} 台设备至目标分组` });
      }
      return sendJson(res, 400, { code: 'UNSUPPORTED_ACTION', message: '不支持的批量操作类型' });
    }

    if (method === 'DELETE' && /^\/api\/v1\/devices\/\d+$/.test(p)) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const id = Number(p.split('/').pop());
      db.prepare('DELETE FROM devices WHERE id = ? AND user_id = ?').run(id, user.id);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && p === '/api/v1/sessions') {
      const user = getAuthUser(req);
      const body = await readBody(req);
      const rawSource = String(body.sourceDeviceId || '').trim();
      const sourceId = rawSource.toUpperCase() === 'MOBILE' ? 'MOBILE' : rawSource.replace(/\D/g, '');
      const targetId = String(body.targetDeviceId || '').replace(/\D/g, '');
      if (!targetId || targetId.length < 6) {
        return sendJson(res, 400, { code: 'INVALID_TARGET', message: '目标设备 ID 无效' });
      }
      if (sourceId && sourceId === targetId) {
        return sendJson(res, 400, { code: 'SELF_CONNECTION_FORBIDDEN', message: '不允许本机远程控制本机' });
      }
      const now = new Date().toISOString();
      const ip = getClientIp(req);
      db.prepare(
        `INSERT INTO session_logs (user_id, source_device_id, target_device_id, target_name, mode, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        user?.id || null,
        sourceId,
        targetId,
        String(body.targetName || ''),
        String(body.mode || 'desktop'),
        now
      );
      recordUserTraffic(db, {
        subjectKey: user ? `user:${user.id}` : `ip:${ip}`,
        username: user?.username || '匿名终端',
        ip,
        country: String(req.headers['cf-ipcountry'] || '未知'),
        remoteSessions: 1,
      });
      return sendJson(res, 201, { ok: true });
    }

    if (method === 'GET' && p === '/api/v1/sessions/me') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { code: 'UNAUTHORIZED', message: '请先登录' });
      const page = Math.max(1, Number(url.searchParams.get('page') || 1));
      const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize') || 10)));
      const total = db.prepare('SELECT COUNT(*) as c FROM session_logs WHERE user_id = ?').get(user.id).c;
      const offset = (page - 1) * pageSize;
      const rows = db
        .prepare(
          `SELECT id, source_device_id, target_device_id, target_name, mode, created_at
           FROM session_logs WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?`
        )
        .all(user.id, pageSize, offset);
      return sendJson(res, 200, {
        sessions: rows,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    }

    // ============ GLOBAL ADMIN PORTAL APIs ============
    if (p.startsWith('/api/v1/admin/')) {
      const admin = getAuthUser(req);
      if (!admin || admin.role !== 'admin') {
        return sendJson(res, 403, { code: 'FORBIDDEN', message: '需要总后台管理员权限' });
      }

      if (method === 'GET' && p === '/api/v1/admin/overview') {
        refreshStaleDevicesOffline();
        const today = todayStr();
        const totalUsers = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
        const activeUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get().c;
        const totalDevices = db.prepare('SELECT COUNT(*) as c FROM devices').get().c;
        const onlineDevices = db.prepare('SELECT COUNT(*) as c FROM devices WHERE is_online = 1').get().c;
        const totalLogins = db.prepare('SELECT COUNT(*) as c FROM login_logs').get().c;
        const totalSessions = db.prepare('SELECT COUNT(*) as c FROM session_logs').get().c;
        const todaySessions = db
          .prepare('SELECT COUNT(*) as c FROM session_logs WHERE substr(created_at, 1, 10) = ?')
          .get(today).c;
        const totalVisits = db.prepare('SELECT COUNT(*) as c FROM web_visits').get().c;
        const todayVisits = db.prepare('SELECT COUNT(*) as c FROM web_visits WHERE date_str = ?').get(today).c;
        const todayUniqueVisitors = db
          .prepare('SELECT COUNT(DISTINCT ip) as c FROM web_visits WHERE date_str = ?')
          .get(today).c;
        const totalDownloads = db.prepare('SELECT COUNT(*) as c FROM download_events').get().c;
        const todayDownloads = db.prepare('SELECT COUNT(*) as c FROM download_events WHERE date_str = ?').get(today).c;
        const totalInstalls = db.prepare('SELECT COUNT(*) as c FROM install_activations').get().c;
        const todayInstalls = db
          .prepare('SELECT COUNT(*) as c FROM install_activations WHERE first_seen_date = ?')
          .get(today).c;
        const todaySecurityBlocks = db
          .prepare('SELECT COUNT(*) as c FROM security_events WHERE date_str = ?')
          .get(today).c;
        const countryStats = db
          .prepare(
            `SELECT country, COUNT(*) as count FROM (
               SELECT country FROM web_visits
               UNION ALL
               SELECT country FROM login_logs
             ) GROUP BY country ORDER BY count DESC LIMIT 8`
          )
          .all();
        const dbSizeBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
        const latestTraffic = db.prepare('SELECT * FROM traffic_samples ORDER BY id DESC LIMIT 1').get() || null;
        const dailyTrend = getDailyGrowthStats(db, 14);
        return sendJson(res, 200, {
          kpi: {
            totalUsers,
            activeUsers,
            totalDevices,
            onlineDevices,
            totalLogins,
            totalSessions,
            todaySessions,
            totalVisits,
            todayVisits,
            todayUniqueVisitors,
            totalDownloads,
            todayDownloads,
            totalInstalls,
            todayInstalls,
            todaySecurityBlocks,
            dbSizeBytes,
          },
          latestTraffic,
          dailyTrend,
          countryStats,
        });
      }

      if (method === 'GET' && p === '/api/v1/admin/analytics/visits') {
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const dateFilter = (url.searchParams.get('date') || '').trim();
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;

        let where = 'WHERE 1=1';
        const params = [];
        if (dateFilter) {
          where += ' AND date_str = ?';
          params.push(dateFilter);
        }
        if (q) {
          where +=
            ' AND (ip LIKE ? OR LOWER(country) LIKE ? OR LOWER(city) LIKE ? OR LOWER(os_name) LIKE ? OR LOWER(path) LIKE ?)';
          const like = `%${q}%`;
          params.push(like, like, like, like, like);
        }
        const total = db.prepare(`SELECT COUNT(*) as c FROM web_visits ${where}`).get(...params).c;
        const rows = db
          .prepare(`SELECT * FROM web_visits ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
          .all(...params, pageSize, offset);
        return sendJson(res, 200, {
          visits: rows,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'GET' && p === '/api/v1/admin/analytics/downloads') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;
        const total = db.prepare('SELECT COUNT(*) as c FROM download_events').get().c;
        const rows = db
          .prepare('SELECT * FROM download_events ORDER BY id DESC LIMIT ? OFFSET ?')
          .all(pageSize, offset);
        return sendJson(res, 200, {
          downloads: rows,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'GET' && p === '/api/v1/admin/analytics/installs') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;
        const total = db.prepare('SELECT COUNT(*) as c FROM install_activations').get().c;
        const rows = db
          .prepare('SELECT * FROM install_activations ORDER BY last_seen_at DESC LIMIT ? OFFSET ?')
          .all(pageSize, offset);
        return sendJson(res, 200, {
          installs: rows,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'GET' && p === '/api/v1/admin/traffic/overview') {
        const today = todayStr();
        const hostNet = readHostNetworkStats();
        const totalMem = os.totalmem() || 1;
        const freeMem = os.freemem() || 0;
        const samples = db
          .prepare('SELECT * FROM traffic_samples ORDER BY id DESC LIMIT 60')
          .all()
          .reverse();
        const todayAgg = db
          .prepare('SELECT COALESCE(SUM(rx_delta), 0) as rx, COALESCE(SUM(tx_delta), 0) as tx FROM traffic_samples WHERE date_str = ?')
          .get(today);
        const topUsers = db
          .prepare(
            `SELECT subject_key, username, ip, country,
                    SUM(api_requests) as api_requests,
                    SUM(api_bytes) as api_bytes,
                    SUM(remote_sessions) as remote_sessions,
                    SUM(download_bytes) as download_bytes,
                    MAX(updated_at) as last_active
             FROM user_traffic_stats
             GROUP BY subject_key
             ORDER BY (SUM(download_bytes) + SUM(api_bytes) + SUM(remote_sessions) * 1048576) DESC
             LIMIT 30`
          )
          .all();
        return sendJson(res, 200, {
          host: {
            iface: hostNet?.iface || 'eth0',
            totalRxBytes: hostNet?.rxBytes || 0,
            totalTxBytes: hostNet?.txBytes || 0,
            todayRxBytes: todayAgg.rx || 0,
            todayTxBytes: todayAgg.tx || 0,
            cpuCores: os.cpus().length,
            cpuLoad: Number((os.loadavg()[0] || 0).toFixed(2)),
            memTotalBytes: totalMem,
            memUsedBytes: totalMem - freeMem,
            memUsedPct: Number((((totalMem - freeMem) / totalMem) * 100).toFixed(1)),
            uptimeSeconds: Math.floor(os.uptime()),
          },
          samples,
          topUsers,
        });
      }

      if (method === 'GET' && p === '/api/v1/admin/security/events') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;
        const total = db.prepare('SELECT COUNT(*) as c FROM security_events').get().c;
        const rows = db
          .prepare('SELECT * FROM security_events ORDER BY id DESC LIMIT ? OFFSET ?')
          .all(pageSize, offset);
        const settings = getSecuritySettings(db);
        return sendJson(res, 200, {
          events: rows,
          settings,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'PUT' && p === '/api/v1/admin/security/settings') {
        const body = await readBody(req);
        const allowedKeys = ['block_cn_ip', 'anti_red_bot_shield', 'cc_rate_limit', 'ip_whitelist'];
        for (const k of allowedKeys) {
          if (body[k] !== undefined) updateSecuritySetting(db, k, body[k]);
        }
        if (body.ip_whitelist !== undefined) guardian.invalidateWhitelistCache();
        return sendJson(res, 200, { ok: true, settings: getSecuritySettings(db) });
      }

      if (method === 'GET' && p === '/api/v1/admin/users') {
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const statusFilter = (url.searchParams.get('status') || 'all').trim();
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;

        let where = 'WHERE 1=1';
        const params = [];
        if (statusFilter === 'active' || statusFilter === 'disabled') {
          where += ' AND u.status = ?';
          params.push(statusFilter);
        }
        if (q) {
          where +=
            " AND (LOWER(u.username) LIKE ? OR LOWER(u.email) LIKE ? OR COALESCE(u.last_login_ip, '') LIKE ? OR LOWER(COALESCE(u.last_login_country, '')) LIKE ?)";
          const like = `%${q}%`;
          params.push(like, like, like, like);
        }

        const total = db.prepare(`SELECT COUNT(*) as c FROM users u ${where}`).get(...params).c;
        const rows = db
          .prepare(
            `SELECT u.*,
              (SELECT COUNT(*) FROM devices d WHERE d.user_id = u.id) as device_count,
              (SELECT COUNT(*) FROM login_logs l WHERE l.user_id = u.id) as login_count
             FROM users u ${where} ORDER BY u.id DESC LIMIT ? OFFSET ?`
          )
          .all(...params, pageSize, offset);

        return sendJson(res, 200, {
          users: rows.map((u) => ({
            ...sanitizeUser(u),
            deviceCount: u.device_count,
            loginCount: u.login_count,
          })),
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'PUT' && /^\/api\/v1\/admin\/users\/\d+\/status$/.test(p)) {
        const id = Number(p.split('/')[5]);
        const body = await readBody(req);
        const status = body.status === 'disabled' ? 'disabled' : 'active';
        const resUpd =
          status === 'disabled'
            ? db
                .prepare(
                  'UPDATE users SET status = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ? AND role != ?'
                )
                .run(status, id, 'admin')
            : db.prepare('UPDATE users SET status = ? WHERE id = ? AND role != ?').run(status, id, 'admin');
        if (!resUpd.changes) {
          return sendJson(res, 404, { code: 'NOT_FOUND', message: '用户不存在或不可修改' });
        }
        if (status === 'disabled') {
          db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(id);
        }
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'DELETE' && /^\/api\/v1\/admin\/users\/\d+$/.test(p)) {
        const id = Number(p.split('/').pop());
        db.prepare("DELETE FROM users WHERE id = ? AND role != 'admin'").run(id);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && p === '/api/v1/admin/devices') {
        refreshStaleDevicesOffline();
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const statusFilter = (url.searchParams.get('status') || 'all').trim();
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;

        let where = 'WHERE 1=1';
        const params = [];
        if (statusFilter === 'online') where += ' AND d.is_online = 1';
        else if (statusFilter === 'offline') where += ' AND d.is_online = 0';
        if (q) {
          where +=
            " AND (LOWER(d.name) LIKE ? OR d.remote_id LIKE ? OR LOWER(u.username) LIKE ? OR LOWER(COALESCE(g.name, '')) LIKE ?)";
          const like = `%${q}%`;
          params.push(like, `%${q.replace(/\s+/g, '')}%`, like, like);
        }

        const total = db
          .prepare(
            `SELECT COUNT(*) as c FROM devices d JOIN users u ON d.user_id = u.id LEFT JOIN device_groups g ON d.group_id = g.id ${where}`
          )
          .get(...params).c;

        const rows = db
          .prepare(
            `SELECT d.id, d.name, d.remote_id, d.has_quick_access, d.os_name, d.device_type, d.hostname, d.is_online, d.last_seen_at, d.created_at,
                    u.username as owner_username, u.email as owner_email, g.name as group_name
             FROM devices d
             JOIN users u ON d.user_id = u.id
             LEFT JOIN device_groups g ON d.group_id = g.id
             ${where}
             ORDER BY d.is_online DESC, d.id DESC
             LIMIT ? OFFSET ?`
          )
          .all(...params, pageSize, offset);
        const devices = rows.map((r) => {
          const wsLive = isHostWsOnline(r.remote_id);
          return {
            ...r,
            deviceType: r.device_type || 'windows',
            isOnline: Boolean(r.is_online) || wsLive,
            mobileReady: wsLive,
          };
        });
        return sendJson(res, 200, {
          devices,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'DELETE' && /^\/api\/v1\/admin\/devices\/\d+$/.test(p)) {
        const id = Number(p.split('/').pop());
        db.prepare('DELETE FROM devices WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && p === '/api/v1/admin/login-logs') {
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const statusFilter = (url.searchParams.get('status') || 'all').trim();
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const offset = (page - 1) * pageSize;

        let where = 'WHERE 1=1';
        const params = [];
        if (statusFilter === 'failed') where += " AND status = 'failed'";
        else if (statusFilter === 'success') where += " AND status != 'failed'";
        if (q) {
          where +=
            " AND (LOWER(username) LIKE ? OR LOWER(email) LIKE ? OR ip LIKE ? OR LOWER(country) LIKE ? OR LOWER(city) LIKE ?)";
          const like = `%${q}%`;
          params.push(like, like, like, like, like);
        }

        const total = db.prepare(`SELECT COUNT(*) as c FROM login_logs ${where}`).get(...params).c;
        const rows = db
          .prepare(`SELECT * FROM login_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
          .all(...params, pageSize, offset);
        return sendJson(res, 200, {
          logs: rows,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'GET' && p === '/api/v1/admin/session-logs') {
        const rows = db
          .prepare(
            `SELECT s.*, u.username FROM session_logs s LEFT JOIN users u ON s.user_id = u.id ORDER BY s.id DESC LIMIT 200`
          )
          .all();
        return sendJson(res, 200, { sessions: rows });
      }

      // ============ AI GUARDIAN AGENT ADMIN APIs ============
      if (method === 'GET' && p === '/api/v1/admin/guardian/status') {
        return sendJson(res, 200, guardian.getStatusSnapshot());
      }

      if (method === 'POST' && p === '/api/v1/admin/guardian/scan') {
        const report = guardian.runPatrol('manual');
        return sendJson(res, 200, { ok: true, report, snapshot: guardian.getStatusSnapshot() });
      }

      if (method === 'POST' && p === '/api/v1/admin/guardian/heal') {
        const heal = guardian.runSelfHeal('operator');
        const report = guardian.runPatrol('manual');
        return sendJson(res, 200, { ok: true, heal, report });
      }

      if (method === 'POST' && p === '/api/v1/admin/guardian/ai-analyze') {
        const result = await guardian.runAiDeepAnalysis('manual');
        if (!result.ok) return sendJson(res, 502, { code: 'LLM_UNAVAILABLE', message: result.error });
        return sendJson(res, 200, { ok: true, llmReport: result.report, snapshot: guardian.getStatusSnapshot() });
      }

      if (method === 'POST' && p === '/api/v1/admin/guardian/chat') {
        const body = await readBody(req);
        const result = await guardian.chatWithGuardian(body?.message, body?.history);
        if (!result.ok) return sendJson(res, 502, { code: 'LLM_UNAVAILABLE', message: result.error });
        return sendJson(res, 200, result);
      }

      if (method === 'PUT' && p === '/api/v1/admin/guardian/config') {
        const body = await readBody(req);
        const config = guardian.updateConfig(body || {});
        const report = guardian.runPatrol('config_change');
        return sendJson(res, 200, { ok: true, config, report });
      }

      if (method === 'GET' && p === '/api/v1/admin/guardian/bans') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 15)));
        const nowIso = new Date().toISOString();
        const total = db.prepare('SELECT COUNT(*) as c FROM guardian_ip_bans WHERE expires_at > ?').get(nowIso).c;
        const bans = db
          .prepare('SELECT * FROM guardian_ip_bans WHERE expires_at > ? ORDER BY banned_at DESC LIMIT ? OFFSET ?')
          .all(nowIso, pageSize, (page - 1) * pageSize);
        return sendJson(res, 200, {
          ok: true,
          bans,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      if (method === 'POST' && p === '/api/v1/admin/guardian/bans') {
        const body = await readBody(req);
        const targetIp = String(body.ip || '').trim();
        if (!/^[\d.:a-fA-F]{3,45}$/.test(targetIp)) {
          return sendJson(res, 400, { code: 'INVALID_IP', message: '请输入有效的 IPv4 或 IPv6 地址' });
        }
        const resBan = guardian.banIp(targetIp, {
          reason: String(body.reason || '管理员手动封禁').trim(),
          source: 'manual',
          severity: 'high',
          durationMin: Number(body.durationMin || 120),
        });
        if (!resBan.ok) {
          return sendJson(res, 400, { code: 'WHITELISTED_IP', message: '该 IP 在白名单中，无法封禁' });
        }
        return sendJson(res, 200, { ok: true, ban: resBan });
      }

      if (method === 'DELETE' && p.startsWith('/api/v1/admin/guardian/bans/')) {
        const targetIp = decodeURIComponent(p.slice('/api/v1/admin/guardian/bans/'.length)).trim();
        const resUnban = guardian.unbanIp(targetIp);
        return sendJson(res, 200, resUnban);
      }

      if (method === 'GET' && p === '/api/v1/admin/guardian/actions') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 20)));
        const total = db.prepare('SELECT COUNT(*) as c FROM guardian_actions').get().c;
        const actions = db
          .prepare('SELECT * FROM guardian_actions ORDER BY id DESC LIMIT ? OFFSET ?')
          .all(pageSize, (page - 1) * pageSize);
        return sendJson(res, 200, {
          ok: true,
          actions,
          pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        });
      }

      const INSPECTABLE_TABLES = new Set([
        'users',
        'device_groups',
        'devices',
        'device_auth_hashes',
        'login_logs',
        'session_logs',
        'password_resets',
        'email_verifications',
        'user_sessions',
        'telemetry_issues',
        'telemetry_events',
        'web_visits',
        'download_events',
        'install_activations',
        'traffic_samples',
        'user_traffic_stats',
        'security_events',
        'security_settings',
        'guardian_ip_bans',
        'guardian_actions',
        'guardian_audits',
        'guardian_config',
        'guardian_llm_reports',
      ]);

      if (method === 'GET' && p === '/api/v1/admin/db/tables') {
        const tables = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
          .all()
          .filter((t) => INSPECTABLE_TABLES.has(t.name))
          .map((t) => ({
            name: t.name,
            count: db.prepare(`SELECT COUNT(*) as c FROM "${t.name}"`).get().c,
          }));
        return sendJson(res, 200, { dbPath: DB_PATH, tables });
      }

      if (method === 'GET' && /^\/api\/v1\/admin\/db\/table\/[a-z_]+$/.test(p)) {
        const table = p.split('/').pop();
        if (!INSPECTABLE_TABLES.has(table)) return sendJson(res, 400, { message: '无效数据表' });
        const rows = db.prepare(`SELECT * FROM "${table}" ORDER BY rowid DESC LIMIT 100`).all();
        // Mask secrets in DB inspector
        const safeRows = rows.map((r) => {
          const copy = { ...r };
          if ('password_hash' in copy) copy.password_hash = '••••••••';
          if ('salt' in copy) copy.salt = '••••••••';
          if ('code_hash' in copy && copy.code_hash) copy.code_hash = '[SHA-256]';
          if ('code' in copy && copy.code) copy.code = '••••••';
          if ('quick_password_enc' in copy && copy.quick_password_enc) copy.quick_password_enc = '[AES-256-GCM]';
          if ('pwd_hash' in copy && copy.pwd_hash) copy.pwd_hash = '[SHA-256]';
          if ('host_secret_hash' in copy && copy.host_secret_hash) copy.host_secret_hash = '[SHA-256]';
          if ('jti' in copy && copy.jti) copy.jti = '[REDACTED]';
          return copy;
        });
        return sendJson(res, 200, { table, rows: safeRows });
      }
    }

    return sendJson(res, 404, { code: 'NOT_FOUND', message: '接口不存在' });
  } catch (err) {
    const status = Number(err?.statusCode || 500);
    if (status >= 500) {
      telemetry.captureException(
        err,
        { http_method: method, http_path: p, http_status: status, client_ip: getClientIp(req) },
        { trace_id: traceId, span_id: spanId }
      );
    }
    return sendJson(res, status, {
      code: err?.code || 'INTERNAL_ERROR',
      message: status >= 500 ? '服务暂时繁忙，请稍后重试' : String(err?.message || '请求处理失败'),
    });
  }
});

function buildIceServers(deviceId = '') {
  const servers = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
  ];
  const turnHost = String(process.env.TURN_HOST || '').trim();
  const turnSecret = String(process.env.TURN_SHARED_SECRET || '').trim();
  const turnPort = Number(process.env.TURN_PORT || 3478) || 3478;
  if (turnHost && turnSecret) {
    const expiry = Math.floor(Date.now() / 1000) + 24 * 3600;
    const username = `${expiry}:${deviceId || 'jb'}`;
    const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
    servers.unshift(
      {
        urls: [
          `turn:${turnHost}:${turnPort}?transport=udp`,
          `turn:${turnHost}:${turnPort}?transport=tcp`,
        ],
        username,
        credential,
      },
      { urls: `stun:${turnHost}:${turnPort}` }
    );
  }
  return servers;
}

attachMobileWsRelay(server, {
  getClientIp,
  getIceServers: buildIceServers,
  verifyHostAuth(deviceId, hostSecret) {
    if (!hostSecret) return false;
    const row = db
      .prepare('SELECT host_secret_hash FROM device_auth_hashes WHERE remote_id = ?')
      .get(deviceId);
    if (!row || !row.host_secret_hash) return false;
    const incomingHash = crypto.createHash('sha256').update(hostSecret).digest('hex');
    const a = Buffer.from(row.host_secret_hash, 'utf8');
    const b = Buffer.from(incomingHash, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
  onHostStatusChange(deviceId, online) {
    const now = new Date().toISOString();
    if (online) {
      db.prepare('UPDATE devices SET is_online = 1, last_seen_at = ? WHERE remote_id = ?').run(now, deviceId);
    } else {
      db.prepare('UPDATE devices SET is_online = 0 WHERE remote_id = ?').run(deviceId);
    }
  },
  onHostKeepalive(deviceId) {
    const now = new Date().toISOString();
    db.prepare('UPDATE devices SET is_online = 1, last_seen_at = ? WHERE remote_id = ?').run(now, deviceId);
  },
});

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`JubaoDesk Backend Platform running at http://${process.env.HOST || '0.0.0.0'}:${PORT}`);
  });
}

export { server, guardian };
