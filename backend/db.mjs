import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(import.meta.dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = process.env.JUBAODESK_DB_PATH || path.join(DATA_DIR, 'jubaodesk.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA busy_timeout = 8000;');
db.exec('PRAGMA temp_store = MEMORY;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'active',
    avatar_color TEXT NOT NULL DEFAULT '#2563EB',
    created_at TEXT NOT NULL,
    last_login_at TEXT,
    last_login_ip TEXT,
    last_login_country TEXT,
    last_login_location TEXT,
    last_device_name TEXT
  );

  CREATE TABLE IF NOT EXISTS device_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    group_id INTEGER,
    name TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    quick_password_enc TEXT DEFAULT '',
    has_quick_access INTEGER NOT NULL DEFAULT 0,
    description TEXT DEFAULT '',
    os_name TEXT DEFAULT 'Windows',
    device_type TEXT NOT NULL DEFAULT 'windows',
    hostname TEXT DEFAULT '',
    is_online INTEGER NOT NULL DEFAULT 0,
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (group_id) REFERENCES device_groups(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS login_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT NOT NULL,
    email TEXT DEFAULT '',
    ip TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT '未知',
    region TEXT DEFAULT '',
    city TEXT DEFAULT '',
    isp TEXT DEFAULT '',
    device_id TEXT DEFAULT '',
    device_name TEXT DEFAULT '',
    os_info TEXT DEFAULT '',
    user_agent TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'success',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS session_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    source_device_id TEXT DEFAULT '',
    target_device_id TEXT NOT NULL,
    target_name TEXT DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'desktop',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_verifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'register',
    code_hash TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    ip TEXT DEFAULT '',
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    jti TEXT NOT NULL UNIQUE,
    device_id TEXT DEFAULT '',
    device_name TEXT DEFAULT '',
    os_info TEXT DEFAULT '',
    ip TEXT DEFAULT '',
    country TEXT DEFAULT '未知',
    city TEXT DEFAULT '',
    revoked INTEGER NOT NULL DEFAULT 0,
    last_active_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS device_auth_hashes (
    remote_id TEXT PRIMARY KEY,
    pwd_hash TEXT NOT NULL,
    host_secret_hash TEXT NOT NULL DEFAULT '',
    device_type TEXT NOT NULL DEFAULT 'windows',
    updated_at TEXT NOT NULL
  );
`);

// Safe incremental migration for existing DBs
for (const sql of [
  "ALTER TABLE email_verifications ADD COLUMN code_hash TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE email_verifications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1',
  'ALTER TABLE devices ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE device_auth_hashes ADD COLUMN host_secret_hash TEXT NOT NULL DEFAULT ''",
]) {
  try {
    db.exec(sql);
  } catch {
    // column already exists
  }
}

// Idempotent PRAGMA table_info migration for device_type on existing DBs
for (const [tableName, alterSql] of [
  ['devices', "ALTER TABLE devices ADD COLUMN device_type TEXT NOT NULL DEFAULT 'windows'"],
  ['device_auth_hashes', "ALTER TABLE device_auth_hashes ADD COLUMN device_type TEXT NOT NULL DEFAULT 'windows'"],
]) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!cols.some((c) => c.name === 'device_type')) {
    db.exec(alterSql);
  }
}

// Deduplicate any historical duplicate (user_id, remote_id) before enforcing unique constraint
try {
  db.exec(`
    DELETE FROM devices
    WHERE id NOT IN (
      SELECT MAX(id) FROM devices GROUP BY user_id, remote_id
    );
  `);
} catch {
  // ignore
}

// High-frequency query indexes for production pagination, heartbeat & multi-device upsert
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_user_remote_unique ON devices(user_id, remote_id);
  CREATE INDEX IF NOT EXISTS idx_devices_remote ON devices(remote_id);
  CREATE INDEX IF NOT EXISTS idx_login_logs_user_id ON login_logs(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_email_verif_lookup ON email_verifications(email, purpose, id DESC);
  CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked, last_active_at DESC);
`);

export function hashOtp(email, purpose, code) {
  return crypto
    .createHash('sha256')
    .update(`${String(email).toLowerCase()}:${purpose}:${String(code).trim()}`)
    .digest('hex');
}

// Crypto helpers — enforce strong secret in production
const RAW_SECRET = (process.env.JUBAODESK_SECRET || '').trim();
if (process.env.NODE_ENV === 'production' && RAW_SECRET.length < 24) {
  throw new Error('FATAL: JUBAODESK_SECRET must be set (>= 24 chars) in production mode');
}
const ENC_SECRET = crypto
  .createHash('sha256')
  .update(RAW_SECRET || 'jubaodesk-local-dev-secret-2026-v1')
  .digest();

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password, hash, salt) {
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export function encryptText(plain) {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_SECRET, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptText(payload) {
  if (!payload || !payload.includes(':')) return '';
  try {
    const [ivHex, tagHex, encHex] = payload.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_SECRET, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

export function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 86400 * 14 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', ENC_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', ENC_SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (data.exp && data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

// Seed initial admin account on fresh database
const adminExists = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
if (!adminExists) {
  const initPwd = (process.env.ADMIN_INIT_PASSWORD || '').trim() || crypto.randomBytes(12).toString('base64url');
  const { hash, salt } = hashPassword(initPwd);
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, salt, role, status, avatar_color, created_at)
       VALUES (?, ?, ?, ?, 'admin', 'active', '#2563EB', ?)`
    )
    .run('admin', process.env.ADMIN_INIT_EMAIL || 'admin@example.com', hash, salt, now);
  db.prepare(`INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)`).run(
    res.lastInsertRowid,
    '我的电脑',
    now
  );
  db.prepare(`INSERT INTO device_groups (user_id, name, created_at) VALUES (?, ?, ?)`).run(
    res.lastInsertRowid,
    '办公设备',
    now
  );
  if (!process.env.ADMIN_INIT_PASSWORD) {
    console.log(`[JubaoDesk] Initialized admin account (username: admin, one-time password: ${initPwd})`);
  }
}
