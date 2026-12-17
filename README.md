# JubaoDesk

**JubaoDesk** is an open-source, self-hostable, TeamViewer/ToDesk-class remote desktop control platform — **100% free for all users**, built with **Electron 35 + React 19 + Tailwind CSS 4 + Node.js 22 + SQLite WAL**.

## Key Features

- **Consumer-Grade Desktop Client (`app/`)**
  - Clean white-and-blue light theme by default with one-click Dark Mode toggle (persisted locally).
  - Allow Remote Control (9-digit ID, one-click refreshable random password, and custom Fixed Password for Quick Access) & Control Remote Device (`Desktop / File Transfer / View Only`).
  - Cloud-synced Device & Group Management with server-side pagination, search, filters, action dropdown menus, inline group rename/delete, and one-click "Add This PC".
  - System tray residency, auto-launch on login, 30s real-time online heartbeat, and in-app update check.
  - Zero server/infrastructure jargon exposed to end users.
- **Zero-Dependency Platform Backend (`backend/`)**
  - Built on Node.js 22 native `node:http` and `node:sqlite` (WAL mode) — zero external npm runtime dependencies.
  - Email OTP registration & password recovery (6-digit SHA-256 hashed OTP, 60s email cooldown, 10/hr IP limit, 5-attempt lockout).
  - Hardened security: Scrypt password hashing, AES-256-GCM fixed-password vault, `token_version` session revocation on password change/reset, 10-failure brute-force lockout, and 1 MB payload DoS guard.
  - GeoIP login auditing & real-time device heartbeat TTL.
- **Official Website & Hidden Operator Console (`web/`)**
  - Modern bright white-and-blue wide-screen official site with smooth micro-interactions.
  - Detached operator console (never linked from public pages; accessed only via configurable `VITE_ADMIN_HASH`) with paginated user/device/login-audit tables, CSV export, SQLite inspector, and AI Diagnostics view.
- **AI-Native Cloud Observability & Telemetry**
  - Self-contained OpenTelemetry-compatible JSON schema with W3C `traceparent`, 20-item FIFO breadcrumbs, 500-item priority ring buffer, fingerprint rate limiting, Gzip batching, exponential backoff, and 60s circuit breaker.
  - Mandatory PII scrubbing (`[REDACTED]`) before data leaves memory.
  - Read-only AI diagnostic APIs: `/internal/ai/issues/top`, `/internal/ai/issues/{fingerprint}/context`, `/internal/ai/traces/{trace_id}`.

## Project Structure

```text
jubaodesk/
├── app/                   # Electron 35 + React 19 + Tailwind 4 Desktop Client
│   ├── electron/          # Main process, preload bridge, remote engine & silent telemetry
│   ├── scripts/           # esbuild bundler (reads optional gitignored .env.local)
│   └── src/               # Consumer UI (Light/Dark dual theme)
├── backend/               # Node 22 + SQLite WAL Platform API & AI Observability Engine
│   ├── server.mjs         # HTTP API, W3C Trace middleware, AI read-only endpoints
│   ├── db.mjs             # SQLite WAL schema, Scrypt, AES-256-GCM, JWT
│   ├── anymail.mjs        # Email OTP delivery adapter
│   ├── telemetry-core.mjs # PII scrubber, ring buffers, circuit breaker, TelemetryClient
│   ├── telemetry-db.mjs   # Issue aggregation, spike detection, trace query layer
│   └── telemetry.test.mjs # Native node:test unit suite
├── web/                   # Official Website & Hidden Admin Console (React 19 + Vite 6)
├── installer/             # Inno Setup 6 Windows x64 installer script
├── payload_config/        # Remote engine config template (RustDesk2.toml.example)
└── .github/workflows/     # GitHub Actions CI (unit tests + dual build gate)
```

## Quick Start (Self-Hosting)

### 1. Backend API

```bash
cp .env.example backend/.env
# Edit backend/.env with your own JUBAODESK_SECRET, ADMIN_INIT_PASSWORD, and mail settings
cd backend
node --experimental-sqlite server.mjs
```

### 2. Official Website & Operator Console

```bash
cd web
npm ci
npm run build
# Serve web/dist behind Nginx and proxy /api/v1/ and /internal/ai/ to 127.0.0.1:3800
```

> **Admin Console Access**: For security, no admin links exist on the public website. Navigate directly to `https://your-domain.com/#jb-ops-console` (or your custom `VITE_ADMIN_HASH`).

### 3. Desktop Client

```bash
cp .env.example app/.env.local
# Set JUBAODESK_SERVER_HOST, JUBAODESK_SERVER_DOMAIN, JUBAODESK_SERVER_KEY, JUBAODESK_API_BASE
cd app
npm ci
npm run build
```

### 4. Run Unit Tests

```bash
node --experimental-sqlite --test backend/telemetry.test.mjs
```

## License

Released under the [MIT License](LICENSE).
