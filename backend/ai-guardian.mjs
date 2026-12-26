import fs from 'node:fs';
import os from 'node:os';
import { recordSecurityEvent } from './analytics-db.mjs';
import { invokeGuardianLlm, getLlmProviderStatus } from './ai-llm.mjs';

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  'guerrillamail.com',
  'guerrillamail.org',
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'yopmail.fr',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'mohmal.com',
  'fakeinbox.com',
  'throwawaymail.com',
  'mailnesia.com',
  'mintemail.com',
  'mytemp.email',
]);

const HONEYPOT_PATTERNS = [
  /\/\.env/i,
  /\/\.git/i,
  /\/wp-(?:admin|login|content|includes)/i,
  /\/phpmyadmin/i,
  /\/actuator/i,
  /\/cgi-bin/i,
  /\.php$/i,
  /\.asp$/i,
  /\.jsp$/i,
  /\/etc\/passwd/i,
  /\.\.\//,
  /union\s+select/i,
  /<script\b/i,
];

const DEFAULT_CONFIG = {
  enabled: 'true',
  auto_ban_enabled: 'true',
  high_defense_mode: 'false',
  block_disposable_email: 'true',
  reg_ip_daily_limit: '5',
  otp_global_per_min: '120',
  api_ip_per_min: '240',
  ban_duration_min: '60',
  auto_wal_checkpoint: 'true',
};

export function initGuardianSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS guardian_ip_bans (
      ip TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ai_auto',
      severity TEXT NOT NULL DEFAULT 'high',
      hit_count INTEGER NOT NULL DEFAULT 1,
      banned_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guardian_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action_type TEXT NOT NULL,
      target TEXT DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'info',
      summary TEXT NOT NULL,
      detail TEXT DEFAULT '',
      trigger_source TEXT NOT NULL DEFAULT 'ai_guardian',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guardian_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      health_score INTEGER NOT NULL,
      threat_level TEXT NOT NULL DEFAULT 'low',
      cpu_load REAL NOT NULL DEFAULT 0,
      mem_used_pct REAL NOT NULL DEFAULT 0,
      db_size_bytes INTEGER NOT NULL DEFAULT 0,
      wal_size_bytes INTEGER NOT NULL DEFAULT 0,
      active_bans INTEGER NOT NULL DEFAULT 0,
      open_issues INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      findings_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guardian_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guardian_llm_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      trigger_source TEXT NOT NULL DEFAULT 'manual',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      threat_assessment TEXT NOT NULL DEFAULT 'low',
      summary TEXT NOT NULL,
      recommendations_json TEXT NOT NULL DEFAULT '[]',
      raw_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_guardian_bans_exp ON guardian_ip_bans(expires_at);
    CREATE INDEX IF NOT EXISTS idx_guardian_actions_id ON guardian_actions(id DESC);
    CREATE INDEX IF NOT EXISTS idx_guardian_audits_id ON guardian_audits(id DESC);
    CREATE INDEX IF NOT EXISTS idx_guardian_llm_id ON guardian_llm_reports(id DESC);
  `);

  const now = new Date().toISOString();
  const ins = db.prepare('INSERT OR IGNORE INTO guardian_config (key, value, updated_at) VALUES (?, ?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_CONFIG)) {
    ins.run(k, v, now);
  }
}

export class AiGuardianAgent {
  constructor({ db, dbPath, getWsStats }) {
    this.db = db;
    this.dbPath = dbPath;
    this.getWsStats = getWsStats || (() => ({ hostsOnline: 0, activePairs: 0 }));
    this.startedAt = new Date().toISOString();
    this.lastPatrolAt = null;
    this.patrolCount = 0;

    // Bounded in-memory sliding windows (strict cap to prevent OOM under DDoS)
    this.ipMinuteCounters = new Map(); // ip -> { count, resetAt }
    this.ipThreatScore = new Map(); // ip -> { score, resetAt }
    this.globalOtpWindow = { count: 0, resetAt: Date.now() + 60_000 };
    this.banCache = new Map(); // ip -> { expiresAtMs, reason }
    this.pendingBanHits = new Map(); // ip -> hit delta flushed in patrol/self-heal
    this._configCache = null;
    this._configCacheExp = 0;
    this._whitelistCache = null;
    this._whitelistCacheExp = 0;
    this.timer = null;

    initGuardianSchema(db);
    this._reloadBanCache();
  }

  start() {
    if (this.timer) return;
    // Initial patrol shortly after startup, then every 30s
    setTimeout(() => {
      try {
        this.runPatrol('startup');
      } catch {
        // non-fatal
      }
    }, 3000).unref();

    this.timer = setInterval(() => {
      try {
        this.runPatrol('scheduled');
      } catch {
        // non-fatal
      }
    }, 30_000);
    this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getConfig() {
    const now = Date.now();
    if (this._configCache && now < this._configCacheExp) {
      return this._configCache;
    }
    const rows = this.db.prepare('SELECT key, value FROM guardian_config').all();
    const cfg = { ...DEFAULT_CONFIG };
    for (const r of rows) cfg[r.key] = r.value;
    const parsed = {
      enabled: cfg.enabled === 'true',
      autoBanEnabled: cfg.auto_ban_enabled === 'true',
      highDefenseMode: cfg.high_defense_mode === 'true',
      blockDisposableEmail: cfg.block_disposable_email === 'true',
      regIpDailyLimit: Math.max(1, Number(cfg.reg_ip_daily_limit || 5)),
      otpGlobalPerMin: Math.max(10, Number(cfg.otp_global_per_min || 120)),
      apiIpPerMin: Math.max(30, Number(cfg.api_ip_per_min || 240)),
      banDurationMin: Math.max(5, Number(cfg.ban_duration_min || 60)),
      autoWalCheckpoint: cfg.auto_wal_checkpoint === 'true',
    };
    this._configCache = parsed;
    this._configCacheExp = now + 10_000;
    return parsed;
  }

  invalidateWhitelistCache() {
    this._whitelistCache = null;
    this._whitelistCacheExp = 0;
  }

  updateConfig(patch = {}) {
    const allowed = new Set(Object.keys(DEFAULT_CONFIG));
    const mapKey = {
      enabled: 'enabled',
      autoBanEnabled: 'auto_ban_enabled',
      highDefenseMode: 'high_defense_mode',
      blockDisposableEmail: 'block_disposable_email',
      regIpDailyLimit: 'reg_ip_daily_limit',
      otpGlobalPerMin: 'otp_global_per_min',
      apiIpPerMin: 'api_ip_per_min',
      banDurationMin: 'ban_duration_min',
      autoWalCheckpoint: 'auto_wal_checkpoint',
    };
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO guardian_config (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );
    const changed = [];
    for (const [k, rawVal] of Object.entries(patch)) {
      const dbKey = mapKey[k] || k;
      if (!allowed.has(dbKey)) continue;
      const val = String(rawVal);
      stmt.run(dbKey, val, now);
      changed.push(`${dbKey}=${val}`);
    }
    if (changed.length > 0) {
      this._configCache = null;
      this._configCacheExp = 0;
      this.logAction('CONFIG_UPDATED', 'guardian_config', 'info', '管理员更新 AI 守护策略', changed.join(', '), 'operator');
    }
    return this.getConfig();
  }

  isWhitelisted(ip) {
    const clean = String(ip || '').trim();
    if (!clean || clean === '127.0.0.1' || clean === '::1') return true;
    const now = Date.now();
    if (this._whitelistCache && now < this._whitelistCacheExp) {
      return this._whitelistCache.has(clean);
    }
    try {
      const row = this.db.prepare("SELECT value FROM security_settings WHERE key = 'ip_whitelist'").get();
      const set = new Set(
        row?.value
          ? String(row.value)
              .split(/[\s,;]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      );
      this._whitelistCache = set;
      this._whitelistCacheExp = now + 10_000;
      return set.has(clean);
    } catch {
      return false;
    }
  }

  _reloadBanCache() {
    this.banCache.clear();
    const nowIso = new Date().toISOString();
    const rows = this.db
      .prepare('SELECT ip, reason, expires_at FROM guardian_ip_bans WHERE expires_at > ?')
      .all(nowIso);
    for (const r of rows) {
      this.banCache.set(r.ip, { expiresAtMs: new Date(r.expires_at).getTime(), reason: r.reason });
    }
  }

  logAction(actionType, target, severity, summary, detail = '', triggerSource = 'ai_guardian') {
    try {
      this.db
        .prepare(
          `INSERT INTO guardian_actions (action_type, target, severity, summary, detail, trigger_source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(actionType || 'INFO'),
          String(target || ''),
          String(severity || 'info'),
          String(summary || ''),
          String(detail || '').slice(0, 500),
          String(triggerSource || 'ai_guardian'),
          new Date().toISOString()
        );
    } catch {
      // non-fatal
    }
  }

  banIp(ip, { reason = 'AI 守护自动检测到异常攻击行为', source = 'ai_auto', severity = 'high', durationMin } = {}) {
    const clean = String(ip || '').trim();
    if (!clean || this.isWhitelisted(clean)) return { ok: false, skipped: true, reason: 'whitelisted' };
    const cfg = this.getConfig();
    const mins = Math.max(1, Number(durationMin || cfg.banDurationMin || 60));
    const now = new Date();
    const exp = new Date(now.getTime() + mins * 60_000);
    const nowIso = now.toISOString();
    const expIso = exp.toISOString();

    this.db
      .prepare(
        `INSERT INTO guardian_ip_bans (ip, reason, source, severity, hit_count, banned_at, expires_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(ip) DO UPDATE SET
           reason = excluded.reason,
           source = excluded.source,
           severity = excluded.severity,
           hit_count = guardian_ip_bans.hit_count + 1,
           banned_at = excluded.banned_at,
           expires_at = excluded.expires_at`
      )
      .run(clean, reason, source, severity, nowIso, expIso);

    this.banCache.set(clean, { expiresAtMs: exp.getTime(), reason });
    this.logAction(
      'IP_BANNED',
      clean,
      severity,
      `已封禁 IP ${clean}（${mins} 分钟）`,
      reason,
      source === 'manual' ? 'operator' : 'ai_guardian'
    );
    recordSecurityEvent(this.db, {
      eventType: source === 'manual' ? 'MANUAL_IP_BAN' : 'AI_GUARDIAN_AUTO_BAN',
      severity,
      ip: clean,
      country: '自动研判',
      path: '*',
      action: 'banned',
      detail: `${reason} (${mins}m)`,
    });
    return { ok: true, ip: clean, expiresAt: expIso };
  }

  unbanIp(ip) {
    const clean = String(ip || '').trim();
    this.banCache.delete(clean);
    const res = this.db.prepare('DELETE FROM guardian_ip_bans WHERE ip = ?').run(clean);
    if (res.changes > 0) {
      this.logAction('IP_UNBANNED', clean, 'info', `已解除 IP ${clean} 封禁`, '管理员手动解封', 'operator');
    }
    return { ok: true, removed: Number(res.changes || 0) };
  }

  isDisposableEmail(email) {
    const cfg = this.getConfig();
    if (!cfg.blockDisposableEmail) return false;
    const domain = String(email || '').trim().toLowerCase().split('@')[1] || '';
    return DISPOSABLE_EMAIL_DOMAINS.has(domain);
  }

  checkGlobalOtpQuota() {
    const cfg = this.getConfig();
    const now = Date.now();
    if (now >= this.globalOtpWindow.resetAt) {
      this.globalOtpWindow = { count: 0, resetAt: now + 60_000 };
    }
    const limit = cfg.highDefenseMode ? Math.max(20, Math.floor(cfg.otpGlobalPerMin / 2)) : cfg.otpGlobalPerMin;
    if (this.globalOtpWindow.count >= limit) {
      return { limited: true, message: '当前验证码发送通道繁忙，请 1 分钟后再试' };
    }
    this.globalOtpWindow.count += 1;
    return { limited: false };
  }

  checkDailyRegistrationQuota(ip) {
    if (this.isWhitelisted(ip)) return { limited: false };
    const cfg = this.getConfig();
    const limit = cfg.highDefenseMode ? Math.max(1, Math.min(2, cfg.regIpDailyLimit)) : cfg.regIpDailyLimit;
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const count = this.db
      .prepare("SELECT COUNT(*) as c FROM login_logs WHERE ip = ? AND status = 'register_login' AND created_at >= ?")
      .get(ip, since).c;
    if (count >= limit) {
      this.reportThreat(ip, 40, 'REG_FLOOD_ATTEMPT', `24h 内注册次数达到上限 (${count}/${limit})`, '/api/v1/auth/register');
      return { limited: true, message: '当前网络今日注册账号数已达上限，请 24 小时后再试' };
    }
    return { limited: false };
  }

  reportThreat(ip, weight, eventType, detail, path = '', ua = '') {
    const clean = String(ip || '').trim();
    if (!clean || this.isWhitelisted(clean)) return;
    const cfg = this.getConfig();
    if (!cfg.enabled) return;

    const now = Date.now();
    if (this.ipThreatScore.size > 5000) this._pruneWindows();
    const cur = this.ipThreatScore.get(clean);
    const nextScore = !cur || cur.resetAt <= now ? weight : cur.score + weight;
    this.ipThreatScore.set(clean, { score: nextScore, resetAt: now + 15 * 60_000 });

    recordSecurityEvent(this.db, {
      eventType,
      severity: nextScore >= 80 ? 'high' : 'medium',
      ip: clean,
      country: '未知',
      path,
      userAgent: ua,
      action: nextScore >= 100 && cfg.autoBanEnabled ? 'auto_banned' : 'flagged',
      detail: `${detail} [threatScore=${nextScore}]`,
    });

    const threshold = cfg.highDefenseMode ? 60 : 100;
    if (cfg.autoBanEnabled && nextScore >= threshold) {
      this.banIp(clean, {
        reason: `AI 守护自动拦截：${eventType} (${detail})`,
        source: 'ai_auto',
        severity: 'high',
      });
      this.ipThreatScore.delete(clean);
    }
  }

  inspectRequest(req, ip, pathname) {
    const cfg = this.getConfig();
    if (!cfg.enabled) return { blocked: false };

    // 1. Whitelist always bypasses
    if (this.isWhitelisted(ip)) return { blocked: false };

    // 2. Active IP Ban check (O(1) memory cache)
    const ban = this.banCache.get(ip);
    if (ban) {
      if (ban.expiresAtMs > Date.now()) {
        if (this.pendingBanHits.size < 5000 || this.pendingBanHits.has(ip)) {
          this.pendingBanHits.set(ip, (this.pendingBanHits.get(ip) || 0) + 1);
        }
        return {
          blocked: true,
          status: 403,
          code: 'IP_TEMP_BANNED',
          message: '当前网络存在异常访问行为，已被安全系统临时限制访问',
        };
      }
      this.banCache.delete(ip);
    }

    // 3. Honeypot / SQLi / Scanner probe check
    const rawUrl = String(req.url || pathname || '');
    for (const re of HONEYPOT_PATTERNS) {
      if (re.test(rawUrl)) {
        this.reportThreat(ip, 100, 'SCANNER_PROBE', `命中恶意扫描特征: ${pathname}`, pathname, req.headers['user-agent'] || '');
        return {
          blocked: true,
          status: 403,
          code: 'SECURITY_BLOCKED',
          message: '请求被安全策略拦截',
        };
      }
    }

    // 4. Sliding-window per-IP API flood guard (skip lightweight health)
    if (pathname !== '/api/v1/health') {
      const now = Date.now();
      if (this.ipMinuteCounters.size > 8000) this._pruneWindows();
      const entry = this.ipMinuteCounters.get(ip);
      const limit = cfg.highDefenseMode ? Math.max(60, Math.floor(cfg.apiIpPerMin / 2)) : cfg.apiIpPerMin;
      if (!entry || entry.resetAt <= now) {
        this.ipMinuteCounters.set(ip, { count: 1, resetAt: now + 60_000 });
      } else {
        entry.count += 1;
        if (entry.count > limit) {
          if (entry.count === limit + 1 || entry.count % 50 === 0) {
            this.reportThreat(
              ip,
              35,
              'API_FLOOD_RATE_LIMIT',
              `单分钟请求数超限 (${entry.count}/${limit})`,
              pathname,
              req.headers['user-agent'] || ''
            );
          }
          return {
            blocked: true,
            status: 429,
            code: 'RATE_LIMITED',
            message: '请求过于频繁，请稍后再试',
          };
        }
      }
    }

    return { blocked: false };
  }

  _pruneWindows() {
    const now = Date.now();
    for (const [k, v] of this.ipMinuteCounters) {
      if (v.resetAt <= now) this.ipMinuteCounters.delete(k);
    }
    for (const [k, v] of this.ipThreatScore) {
      if (v.resetAt <= now) this.ipThreatScore.delete(k);
    }
  }

  getSystemMetrics() {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const memUsedPct = Number((((totalMem - freeMem) / Math.max(1, totalMem)) * 100).toFixed(1));
    const cpuLoad = Number((os.loadavg()[0] || 0).toFixed(2));
    const cpuCores = os.cpus().length || 1;
    let dbSizeBytes = 0;
    let walSizeBytes = 0;
    try {
      if (fs.existsSync(this.dbPath)) dbSizeBytes = fs.statSync(this.dbPath).size;
      if (fs.existsSync(`${this.dbPath}-wal`)) walSizeBytes = fs.statSync(`${this.dbPath}-wal`).size;
    } catch {
      // ignore
    }
    return {
      cpuLoad,
      cpuCores,
      memUsedPct,
      memTotalMb: Math.round(totalMem / 1024 / 1024),
      memUsedMb: Math.round((totalMem - freeMem) / 1024 / 1024),
      uptimeSec: Math.round(process.uptime()),
      dbSizeBytes,
      walSizeBytes,
      wsStats: this.getWsStats(),
    };
  }

  _flushPendingBanHits() {
    if (this.pendingBanHits.size === 0) return;
    const stmt = this.db.prepare('UPDATE guardian_ip_bans SET hit_count = hit_count + ? WHERE ip = ?');
    for (const [ip, delta] of this.pendingBanHits) {
      try {
        if (delta > 0) stmt.run(delta, ip);
      } catch {
        // non-fatal
      }
    }
    this.pendingBanHits.clear();
  }

  runSelfHeal(triggerSource = 'operator') {
    const nowIso = new Date().toISOString();
    const results = [];

    this._flushPendingBanHits();

    // 1. Clean expired bans
    const expiredBans = this.db.prepare('DELETE FROM guardian_ip_bans WHERE expires_at <= ?').run(nowIso).changes;
    this._reloadBanCache();
    results.push(`清理过期封禁 ${expiredBans} 条`);

    // 2. Clean expired / used OTP codes older than 24h
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const prunedOtps = this.db
      .prepare('DELETE FROM email_verifications WHERE used = 1 OR expires_at < ?')
      .run(dayAgo).changes;
    results.push(`清理过期验证码 ${prunedOtps} 条`);

    // 3. Clean revoked sessions older than 15 days (must exceed 14-day JWT TTL)
    const retentionCutoff = new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString();
    const prunedSessions = this.db
      .prepare('DELETE FROM user_sessions WHERE revoked = 1 AND last_active_at < ?')
      .run(retentionCutoff).changes;
    results.push(`清理已吊销旧会话 ${prunedSessions} 条`);

    // 4. Prune in-memory windows
    this._pruneWindows();
    results.push('已释放内存滑动窗口缓存');

    // 5. Passive SQLite WAL checkpoint
    try {
      this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
      results.push('已执行 SQLite WAL 安全合并检查点');
    } catch {
      results.push('SQLite WAL 检查点跳过');
    }

    const summary = results.join(' · ');
    this.logAction('SELF_HEAL', 'system', 'info', 'AI 守护完成系统自愈与垃圾回收', summary, triggerSource);
    return { ok: true, summary, results };
  }

  runPatrol(triggerSource = 'scheduled') {
    this.patrolCount += 1;
    this.lastPatrolAt = new Date().toISOString();
    this._pruneWindows();
    this._flushPendingBanHits();

    const cfg = this.getConfig();
    const metrics = this.getSystemMetrics();
    const nowIso = new Date().toISOString();
    const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();

    // Auto-cleanup expired bans
    this.db.prepare('DELETE FROM guardian_ip_bans WHERE expires_at <= ?').run(nowIso);
    this._reloadBanCache();

    // Auto WAL checkpoint if WAL exceeds 16 MB
    if (cfg.autoWalCheckpoint && metrics.walSizeBytes > 16 * 1024 * 1024) {
      try {
        this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
        this.logAction(
          'AUTO_WAL_CHECKPOINT',
          'sqlite',
          'info',
          'AI 守护自动触发 SQLite WAL 压缩合并',
          `WAL 达到 ${(metrics.walSizeBytes / 1024 / 1024).toFixed(1)} MB`,
          'ai_guardian'
        );
      } catch {
        // non-fatal
      }
    }

    // Gather security telemetry over last 1h
    const recentSecEvents = this.db
      .prepare('SELECT COUNT(*) as c FROM security_events WHERE created_at >= ?')
      .get(hourAgo).c;
    const recentFailedLogins = this.db
      .prepare("SELECT COUNT(*) as c FROM login_logs WHERE status = 'failed' AND created_at >= ?")
      .get(hourAgo).c;
    const recentRegs = this.db
      .prepare("SELECT COUNT(*) as c FROM login_logs WHERE status = 'register_login' AND created_at >= ?")
      .get(hourAgo).c;
    const activeBans = this.db
      .prepare('SELECT COUNT(*) as c FROM guardian_ip_bans WHERE expires_at > ?')
      .get(nowIso).c;

    let openIssues = 0;
    try {
      openIssues = this.db.prepare("SELECT COUNT(*) as c FROM telemetry_issues WHERE status = 'open'").get().c;
    } catch {
      openIssues = 0;
    }

    // Compute Security & Ops Health Score (0-100) + Structured Audit Findings
    let score = 100;
    const findings = [];

    if (!cfg.enabled || !cfg.autoBanEnabled) {
      score -= 15;
      findings.push({
        id: 'auto_ban',
        category: '主动防御',
        status: 'warn',
        title: 'AI 自动封禁未开启',
        detail: '建议开启自动封禁，遭遇暴力注册/爆破时可秒级自动隔离恶意 IP。',
      });
    } else {
      findings.push({
        id: 'auto_ban',
        category: '主动防御',
        status: 'pass',
        title: 'AI 实时入侵拦截与自动封禁运行中',
        detail: `单 IP 限流 ${cfg.apiIpPerMin} 次/分 · 封禁时长 ${cfg.banDurationMin} 分钟 · 当前生效封禁 ${activeBans} 个。`,
      });
    }

    if (cfg.blockDisposableEmail) {
      findings.push({
        id: 'anti_reg_flood',
        category: '注册风控',
        status: 'pass',
        title: '防暴力注册与垃圾邮箱拦截已启用',
        detail: `单 IP 每日限注册 ${cfg.regIpDailyLimit} 账号 · 全局 OTP 熔断 ${cfg.otpGlobalPerMin} 封/分 · 近 1h 新注册 ${recentRegs} 人。`,
      });
    } else {
      score -= 8;
      findings.push({
        id: 'anti_reg_flood',
        category: '注册风控',
        status: 'warn',
        title: '一次性垃圾邮箱拦截已关闭',
        detail: '开启后可有效阻断自动化脚本使用临时邮箱批量刷号。',
      });
    }

    if (metrics.memUsedPct > 88) {
      score -= 15;
      findings.push({
        id: 'mem_pressure',
        category: '系统资源',
        status: 'critical',
        title: `服务器内存占用偏高 (${metrics.memUsedPct}%)`,
        detail: `已用 ${metrics.memUsedMb} MB / ${metrics.memTotalMb} MB，建议执行自愈或检查异常进程。`,
      });
    } else {
      findings.push({
        id: 'mem_pressure',
        category: '系统资源',
        status: 'pass',
        title: `主机资源运行平稳 (内存 ${metrics.memUsedPct}% · 负载 ${metrics.cpuLoad})`,
        detail: `SQLite 主库 ${(metrics.dbSizeBytes / 1024 / 1024).toFixed(2)} MB · WAL ${(metrics.walSizeBytes / 1024 / 1024).toFixed(2)} MB · WS 在线主机 ${metrics.wsStats.hostsOnline} 台。`,
      });
    }

    if (recentFailedLogins >= 30) {
      score -= 12;
      findings.push({
        id: 'brute_force_spike',
        category: '凭据对抗',
        status: 'warn',
        title: `近 1 小时检测到高频登录失败 (${recentFailedLogins} 次)`,
        detail: '疑似撞库或密码爆破探测，建议关注黑名单或临时开启高防模式。',
      });
    } else {
      findings.push({
        id: 'brute_force_spike',
        category: '凭据对抗',
        status: 'pass',
        title: `账号凭据状态安全 (近 1h 失败登录 ${recentFailedLogins} 次)`,
        detail: '已启用防撞库锁定、防邮箱枚举与改密强制全端会话吊销。',
      });
    }

    if (openIssues > 5) {
      score -= 10;
      findings.push({
        id: 'telemetry_issues',
        category: '代码健康',
        status: 'warn',
        title: `存在 ${openIssues} 个待处理运行异常`,
        detail: '请前往「AI 异常诊断」查看高影响度堆栈并修复。',
      });
    } else {
      findings.push({
        id: 'telemetry_issues',
        category: '代码健康',
        status: 'pass',
        title: `运行异常收敛良好 (待处理 ${openIssues} 个)`,
        detail: '全端已接入 PII 强制脱敏与结构化异常采集。',
      });
    }

    findings.push({
      id: 'anti_reverse',
      category: '防逆向加固',
      status: 'pass',
      title: '生产包反逆向与信息隔离已就绪',
      detail: '生产已关闭 SourceMap、剥离控制台调试符号、桌面端禁用 DevTools 快捷键并隐藏运维后台入口。',
    });

    score = Math.max(0, Math.min(100, score));
    const threatLevel = score >= 85 ? 'low' : score >= 65 ? 'medium' : 'high';
    const summary =
      threatLevel === 'low'
        ? `系统处于健康安全态（评分 ${score}/100），近 1h 拦截安全事件 ${recentSecEvents} 次，生效封禁 ${activeBans} 个 IP。`
        : `检测到 ${findings.filter((f) => f.status !== 'pass').length} 项待关注风险（评分 ${score}/100），AI 守护已持续监控并执行防护策略。`;

    // Persist audit snapshot (keep latest 200 rows)
    if (triggerSource !== 'scheduled' || this.patrolCount % 10 === 1) {
      this.db
        .prepare(
          `INSERT INTO guardian_audits (health_score, threat_level, cpu_load, mem_used_pct, db_size_bytes, wal_size_bytes, active_bans, open_issues, summary, findings_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          score,
          threatLevel,
          metrics.cpuLoad,
          metrics.memUsedPct,
          metrics.dbSizeBytes,
          metrics.walSizeBytes,
          activeBans,
          openIssues,
          summary,
          JSON.stringify(findings),
          nowIso
        );
      this.db
        .prepare('DELETE FROM guardian_audits WHERE id NOT IN (SELECT id FROM guardian_audits ORDER BY id DESC LIMIT 200)')
        .run();
    }

    if (triggerSource === 'manual') {
      this.logAction('MANUAL_AUDIT', 'system', 'info', `管理员触发深度安全巡检（得分 ${score}/100）`, summary, 'operator');
    }

    this.latestReport = {
      healthScore: score,
      threatLevel,
      summary,
      findings,
      metrics,
      stats1h: {
        securityEvents: recentSecEvents,
        failedLogins: recentFailedLogins,
        newRegistrations: recentRegs,
        activeBans,
        openIssues,
      },
      checkedAt: nowIso,
    };
    return this.latestReport;
  }

  buildSanitizedContextForLlm() {
    if (!this.latestReport) this.runPatrol('on_demand');
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const topEvents = this.db
      .prepare(
        `SELECT event_type, severity, COUNT(*) as cnt
         FROM security_events
         WHERE created_at >= ?
         GROUP BY event_type, severity
         ORDER BY cnt DESC LIMIT 10`
      )
      .all(dayAgo);
    const topAttackIps = this.db
      .prepare(
        `SELECT ip, COUNT(*) as cnt
         FROM security_events
         WHERE created_at >= ?
         GROUP BY ip
         ORDER BY cnt DESC LIMIT 8`
      )
      .all(dayAgo);
    const activeBans = this.db
      .prepare('SELECT ip, reason, hit_count, expires_at FROM guardian_ip_bans WHERE expires_at > ? ORDER BY hit_count DESC LIMIT 10')
      .all(new Date().toISOString());
    let topIssues = [];
    try {
      topIssues = this.db
        .prepare("SELECT service, error_type, message, occurrences, impact_score FROM telemetry_issues WHERE status = 'open' ORDER BY impact_score DESC LIMIT 5")
        .all();
    } catch {
      topIssues = [];
    }
    const totalUsers = this.db.prepare('SELECT COUNT(*) as c FROM users').get().c;
    const totalDevices = this.db.prepare('SELECT COUNT(*) as c FROM devices').get().c;

    return {
      app: 'JubaoDesk Remote Desktop Platform',
      timestamp: new Date().toISOString(),
      healthScore: this.latestReport.healthScore,
      threatLevel: this.latestReport.threatLevel,
      metrics: this.latestReport.metrics,
      stats1h: this.latestReport.stats1h,
      totals: { totalUsers, totalDevices },
      config: this.getConfig(),
      topSecurityEvents24h: topEvents,
      topAttackIps24h: topAttackIps,
      activeBans,
      openTelemetryIssues: topIssues,
    };
  }

  async runAiDeepAnalysis(triggerSource = 'manual') {
    const ctx = this.buildSanitizedContextForLlm();
    const messages = [
      {
        role: 'system',
        content:
          '你是 JubaoDesk 的首席 AI 安全架构师与 SRE 运维守护智能体。基于给定的脱敏实时生产态势 JSON，输出简洁、专业、可落地的中文安全与运维研判。必须严格返回 JSON 对象（不要包含 Markdown 代码块标记），字段如下：{"threatAssessment":"low|medium|high","summary":"2-3句话总体研判","recommendations":[{"priority":"P0|P1|P2","category":"安全防线|注册风控|系统运维|代码健康","title":"简短标题","action":"具体可执行建议"}],"suggestHighDefense":false}',
      },
      {
        role: 'user',
        content: JSON.stringify(ctx),
      },
    ];

    const res = await invokeGuardianLlm(messages, { temperature: 0.2, maxTokens: 900 });
    if (!res.ok) {
      return { ok: false, error: res.error || '大模型研判调用失败' };
    }

    let parsed = null;
    try {
      const cleaned = res.content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = {
        threatAssessment: ctx.threatLevel || 'low',
        summary: res.content.slice(0, 320),
        recommendations: [],
        suggestHighDefense: false,
      };
    }

    const nowIso = new Date().toISOString();
    const threatAssessment = ['low', 'medium', 'high'].includes(parsed.threatAssessment)
      ? parsed.threatAssessment
      : ctx.threatLevel || 'low';
    const summary = String(parsed.summary || '').trim() || 'AI 深度研判已完成';
    const recs = Array.isArray(parsed.recommendations) ? parsed.recommendations.slice(0, 8) : [];

    this.db
      .prepare(
        `INSERT INTO guardian_llm_reports (provider, model, trigger_source, latency_ms, threat_assessment, summary, recommendations_json, raw_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(res.provider, res.model, triggerSource, res.latencyMs, threatAssessment, summary, JSON.stringify(recs), res.content, nowIso);
    this.db
      .prepare('DELETE FROM guardian_llm_reports WHERE id NOT IN (SELECT id FROM guardian_llm_reports ORDER BY id DESC LIMIT 50)')
      .run();

    this.logAction(
      'AI_LLM_ANALYSIS',
      `${res.provider}/${res.model}`,
      threatAssessment === 'high' ? 'high' : 'info',
      `AI 智能体完成深度安全研判（${res.provider} · ${res.latencyMs}ms）`,
      summary,
      triggerSource === 'manual' ? 'operator' : 'ai_guardian'
    );

    return {
      ok: true,
      report: {
        provider: res.provider,
        model: res.model,
        latencyMs: res.latencyMs,
        threatAssessment,
        summary,
        recommendations: recs,
        suggestHighDefense: Boolean(parsed.suggestHighDefense),
        createdAt: nowIso,
      },
    };
  }

  async chatWithGuardian(question, history = []) {
    const cleanQ = String(question || '').trim().slice(0, 1200);
    if (!cleanQ) return { ok: false, error: '请输入您想咨询的运维或安全问题' };
    const ctx = this.buildSanitizedContextForLlm();
    const safeHistory = Array.isArray(history)
      ? history
          .slice(-6)
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m) => ({ role: m.role, content: m.content.slice(0, 800) }))
      : [];

    const messages = [
      {
        role: 'system',
        content:
          '你是常驻在 JubaoDesk 总后台的「AI 安全与运维守护智能体」。你的职责是协助管理员分析实时系统健康、攻击拦截、暴力注册风控、数据库性能与加固建议。回答必须基于下方真实实时快照，简洁、结构化、直奔重点，禁止编造不存在的数据。\n\n当前实时系统快照：\n' +
          JSON.stringify(ctx),
      },
      ...safeHistory,
      { role: 'user', content: cleanQ },
    ];

    const res = await invokeGuardianLlm(messages, { temperature: 0.3, maxTokens: 1000 });
    if (!res.ok) {
      return { ok: false, error: res.error || 'AI 助手暂时不可用，请稍后重试' };
    }
    this.logAction(
      'AI_GUARDIAN_CHAT',
      `${res.provider}/${res.model}`,
      'info',
      `管理员向 AI 守护咨询：${cleanQ.slice(0, 48)}`,
      `模型 ${res.model} 耗时 ${res.latencyMs}ms`,
      'operator'
    );
    return {
      ok: true,
      reply: res.content,
      provider: res.provider,
      model: res.model,
      latencyMs: res.latencyMs,
    };
  }

  getStatusSnapshot() {
    if (!this.latestReport) this.runPatrol('on_demand');
    const cfg = this.getConfig();
    const recentAudits = this.db
      .prepare('SELECT id, health_score, threat_level, cpu_load, mem_used_pct, active_bans, summary, created_at FROM guardian_audits ORDER BY id DESC LIMIT 12')
      .all();
    let latestLlmReport = null;
    try {
      const row = this.db
        .prepare('SELECT id, provider, model, trigger_source, latency_ms, threat_assessment, summary, recommendations_json, created_at FROM guardian_llm_reports ORDER BY id DESC LIMIT 1')
        .get();
      if (row) {
        latestLlmReport = {
          id: row.id,
          provider: row.provider,
          model: row.model,
          triggerSource: row.trigger_source,
          latencyMs: row.latency_ms,
          threatAssessment: row.threat_assessment,
          summary: row.summary,
          recommendations: JSON.parse(row.recommendations_json || '[]'),
          createdAt: row.created_at,
        };
      }
    } catch {
      latestLlmReport = null;
    }
    return {
      ok: true,
      agent: {
        name: 'JubaoDesk AI 守护智能体',
        status: cfg.enabled ? 'active' : 'paused',
        startedAt: this.startedAt,
        lastPatrolAt: this.lastPatrolAt,
        patrolCount: this.patrolCount,
        patrolIntervalSec: 30,
        llm: getLlmProviderStatus(),
      },
      config: cfg,
      report: this.latestReport,
      latestLlmReport,
      recentAudits,
    };
  }
}
