import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizePayload, sanitizeString, computeFingerprint } from './telemetry-core.mjs';

const BACKEND_ROOT_REAL = fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)));
const MAX_SNIPPET_FILE_BYTES = 512 * 1024;
const ALLOWED_SNIPPET_EXTS = new Set(['.mjs', '.js']);

export function initTelemetrySchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS telemetry_issues (
      fingerprint TEXT PRIMARY KEY,
      service TEXT NOT NULL DEFAULT 'unknown',
      error_type TEXT NOT NULL DEFAULT 'Error',
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      occurrences INTEGER NOT NULL DEFAULT 1,
      affected_users_json TEXT NOT NULL DEFAULT '[]',
      affected_users_count INTEGER NOT NULL DEFAULT 0,
      impact_score INTEGER NOT NULL DEFAULT 1,
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      last_build_sha TEXT DEFAULT '',
      last_version TEXT DEFAULT '',
      spike_detected_at TEXT DEFAULT '',
      sample_event_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS telemetry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      trace_id TEXT NOT NULL,
      span_id TEXT DEFAULT '',
      level TEXT NOT NULL DEFAULT 'ERROR',
      service TEXT NOT NULL DEFAULT 'unknown',
      version TEXT DEFAULT '',
      build_sha TEXT DEFAULT '',
      user_id TEXT DEFAULT '',
      message TEXT DEFAULT '',
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS telemetry_sourcemaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service TEXT NOT NULL,
      version TEXT NOT NULL,
      build_sha TEXT NOT NULL,
      file_name TEXT NOT NULL,
      map_path TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tel_issues_impact ON telemetry_issues(status, impact_score DESC);
    CREATE INDEX IF NOT EXISTS idx_tel_events_fp ON telemetry_events(fingerprint, id DESC);
    CREATE INDEX IF NOT EXISTS idx_tel_events_trace ON telemetry_events(trace_id, id ASC);
    CREATE INDEX IF NOT EXISTS idx_tel_events_created ON telemetry_events(created_at);
  `);
}

export function extractLocalCodeSnippet(filePath, lineNum, radius = 3) {
  try {
    if (!filePath || typeof filePath !== 'string' || !lineNum || lineNum <= 0) return null;
    const clean = filePath.replace(/^file:\/\//, '').replace(/^\/([A-Za-z]:)/, '$1');
    const resolved = fs.realpathSync(clean);
    const rootWithSep = BACKEND_ROOT_REAL.endsWith(path.sep)
      ? BACKEND_ROOT_REAL
      : BACKEND_ROOT_REAL + path.sep;
    const isWindows = process.platform === 'win32';
    const normResolved = isWindows ? resolved.toLowerCase() : resolved;
    const normRootWithSep = isWindows ? rootWithSep.toLowerCase() : rootWithSep;
    if (!normResolved.startsWith(normRootWithSep)) return null;
    const ext = path.extname(resolved).toLowerCase();
    if (!ALLOWED_SNIPPET_EXTS.has(ext)) return null;
    const st = fs.statSync(resolved);
    if (!st.isFile() || st.size > MAX_SNIPPET_FILE_BYTES) return null;
    const lines = fs.readFileSync(resolved, 'utf8').split('\n');
    const start = Math.max(1, lineNum - radius);
    const end = Math.min(lines.length, lineNum + radius);
    const snippet = [];
    for (let i = start; i <= end; i++) {
      snippet.push(`${i === lineNum ? '>' : ' '} ${i} | ${lines[i - 1]}`);
    }
    return sanitizeString(snippet.join('\n'));
  } catch {
    return null;
  }
}

export function ingestTelemetryEvents(db, rawEvents) {
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) return { accepted: 0 };
  let accepted = 0;

  const insertEvent = db.prepare(`
    INSERT INTO telemetry_events (event_id, fingerprint, trace_id, span_id, level, service, version, build_sha, user_id, message, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const selectIssue = db.prepare('SELECT * FROM telemetry_issues WHERE fingerprint = ?');
  const insertIssue = db.prepare(`
    INSERT INTO telemetry_issues (
      fingerprint, service, error_type, message, status, occurrences,
      affected_users_json, affected_users_count, impact_score,
      first_seen, last_seen, last_build_sha, last_version, spike_detected_at, sample_event_json
    ) VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
  `);
  const updateIssue = db.prepare(`
    UPDATE telemetry_issues
    SET occurrences = ?, affected_users_json = ?, affected_users_count = ?,
        impact_score = ?, last_seen = ?, last_build_sha = ?, last_version = ?,
        spike_detected_at = ?, sample_event_json = ?, message = ?
    WHERE fingerprint = ?
  `);

  const recentCountStmt = db.prepare(
    'SELECT COUNT(*) as c FROM telemetry_events WHERE fingerprint = ? AND created_at >= ?'
  );

  for (const raw of rawEvents.slice(0, 100)) {
    try {
      const ev = sanitizePayload(raw);
      const now = ev.timestamp || new Date().toISOString();
      const level = String(ev.level || 'ERROR').toUpperCase();
      const service = String(ev.service || 'unknown');
      const version = String(ev.version || '');
      const buildSha = String(ev.git_commit_sha || ev.build_sha || '');
      const traceId = String(ev.trace_id || '00000000000000000000000000000000');
      const spanId = String(ev.span_id || '');
      const eventId = String(ev.event_id || `${Date.now()}-${accepted}`);
      const errType = String(ev.error?.type || level);
      const message = String(ev.message || ev.error?.message || '').slice(0, 500);
      const fp =
        String(ev.fingerprint || '').trim() ||
        computeFingerprint(errType, ev.error?.frames || ev.error?.stack || [], message);
      const userId = String(ev.user?.id || ev.context?.deviceId || '');
      const addCount = 1 + Math.max(0, Number(ev.suppressed_count || 0));

      // Enrich server-side frames with code_snippet ONLY for backend service events
      if (service === 'jubaodesk-backend' && Array.isArray(ev.error?.frames)) {
        for (const f of ev.error.frames.slice(0, 5)) {
          if (!f.code_snippet && f.file && f.line) {
            const snip = extractLocalCodeSnippet(f.file, f.line);
            if (snip) f.code_snippet = snip;
          }
        }
      }

      const payloadJson = JSON.stringify(ev);
      insertEvent.run(eventId, fp, traceId, spanId, level, service, version, buildSha, userId, message, payloadJson, now);

      if (level === 'ERROR' || level === 'FATAL' || level === 'WARN') {
        const existing = selectIssue.get(fp);
        if (!existing) {
          const users = userId ? [userId] : [];
          const impact = users.length * 10 + addCount;
          insertIssue.run(
            fp,
            service,
            errType,
            message,
            addCount,
            JSON.stringify(users),
            users.length,
            impact,
            now,
            now,
            buildSha,
            version,
            payloadJson
          );
        } else {
          let users = [];
          try {
            users = JSON.parse(existing.affected_users_json || '[]');
          } catch {
            users = [];
          }
          if (userId && !users.includes(userId) && users.length < 5000) {
            users.push(userId);
          }
          const nextOcc = Number(existing.occurrences || 0) + addCount;
          const impact = users.length * 10 + nextOcc;
          const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
          const recent5m = recentCountStmt.get(fp, fiveMinAgo).c;
          const spikeAt = recent5m >= 5 ? now : existing.spike_detected_at || '';

          updateIssue.run(
            nextOcc,
            JSON.stringify(users),
            users.length,
            impact,
            now,
            buildSha || existing.last_build_sha,
            version || existing.last_version,
            spikeAt,
            payloadJson,
            message || existing.message,
            fp
          );
        }
      }
      accepted += 1;
    } catch {
      // skip malformed item without crashing batch
    }
  }
  return { accepted };
}

export function getTopAiIssues(db, limit = 20, status = 'open') {
  const safeLimit = Math.min(100, Math.max(1, Number(limit || 20)));
  const where = status === 'all' ? '' : 'WHERE status = ?';
  const rows = status === 'all'
    ? db
        .prepare(
          `SELECT fingerprint, service, error_type, message, status, occurrences, affected_users_count,
                  impact_score, first_seen, last_seen, last_build_sha, last_version, spike_detected_at
           FROM telemetry_issues ORDER BY impact_score DESC, last_seen DESC LIMIT ?`
        )
        .all(safeLimit)
    : db
        .prepare(
          `SELECT fingerprint, service, error_type, message, status, occurrences, affected_users_count,
                  impact_score, first_seen, last_seen, last_build_sha, last_version, spike_detected_at
           FROM telemetry_issues ${where} ORDER BY impact_score DESC, last_seen DESC LIMIT ?`
        )
        .all(status, safeLimit);
  return rows;
}

export function getAiIssueContext(db, fingerprint) {
  const issue = db.prepare('SELECT * FROM telemetry_issues WHERE fingerprint = ?').get(fingerprint);
  if (!issue) return null;
  let sample = {};
  try {
    sample = JSON.parse(issue.sample_event_json || '{}');
  } catch {
    sample = {};
  }
  const timeline = db
    .prepare(
      `SELECT substr(created_at, 1, 16) as minute_bucket, COUNT(*) as count
       FROM telemetry_events WHERE fingerprint = ?
       GROUP BY minute_bucket ORDER BY minute_bucket DESC LIMIT 30`
    )
    .all(fingerprint);

  return {
    fingerprint: issue.fingerprint,
    service: issue.service,
    error_type: issue.error_type,
    message: issue.message,
    status: issue.status,
    occurrences: issue.occurrences,
    affected_users_count: issue.affected_users_count,
    impact_score: issue.impact_score,
    first_seen: issue.first_seen,
    last_seen: issue.last_seen,
    git_commit_sha: issue.last_build_sha,
    version: issue.last_version,
    spike_detected_at: issue.spike_detected_at || null,
    latest_sample: sample,
    breadcrumbs: sample.breadcrumbs || [],
    frequency_timeline: timeline,
  };
}

export function getAiTrace(db, traceId) {
  const rows = db
    .prepare(
      `SELECT event_id, fingerprint, trace_id, span_id, level, service, version, build_sha, message, payload_json, created_at
       FROM telemetry_events WHERE trace_id = ? ORDER BY id ASC LIMIT 200`
    )
    .all(traceId);
  return rows.map((r) => {
    let payload = {};
    try {
      payload = JSON.parse(r.payload_json || '{}');
    } catch {
      payload = {};
    }
    return {
      event_id: r.event_id,
      fingerprint: r.fingerprint,
      trace_id: r.trace_id,
      span_id: r.span_id,
      level: r.level,
      service: r.service,
      version: r.version,
      git_commit_sha: r.build_sha,
      message: r.message,
      created_at: r.created_at,
      context: payload.context || {},
      error: payload.error || null,
      breadcrumbs: payload.breadcrumbs || [],
    };
  });
}

export function pruneOldTelemetry(db, retentionDays = 30) {
  const cutoff = new Date(Date.now() - retentionDays * 86400_000).toISOString();
  db.prepare('DELETE FROM telemetry_events WHERE created_at < ?').run(cutoff);
}
