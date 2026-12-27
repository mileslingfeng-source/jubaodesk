# AGENTS.md — JubaoDesk Production Engineering Guardrails & Anti-Regression Rules

> **Read First**: Before changing any code in a new session, read this file alongside [CHANGELOG.md](CHANGELOG.md) and [docs/PROJECT_HANDOFF.md](docs/PROJECT_HANDOFF.md). Never revert or break any invariant below.

1. **Audience Isolation (Consumer vs. Operator)**:
   - Never expose raw HTML error pages (`<html>`, `nginx`, `cloudflare`), stack traces, server IPs, relay keys, AnyMail raw errors, or admin console links in consumer-facing desktop, mobile, or website UI.
   - All non-JSON or 4xx/5xx HTTP failures in `app/electron/engine.ts`, `mobile/src/lib/api.ts`, and `web/src/` must map through a user-friendly message sanitizer before reaching UI state.
2. **WAF / Anti-Bot Compatibility & Domestic CN IP Policy**:
   - Every outbound HTTP/HTTPS/WSS request from Electron (`backendFetch`, `telemetry.ts`, `mobile-host.ts`) MUST explicitly send a non-empty `User-Agent` header (`JubaoDesk-Desktop/<version>`). Empty User-Agent requests are hard-blocked (`403`) at the Nginx edge.
   - `backendFetch` MUST use domain HTTPS (`https://desk.agentsai.top`) first and only fall back to direct-IP TLS SNI on DNS/network failure — bare-IP TLS gets `ECONNRESET` on proxy/TUN/ISP paths. `devices:list` MUST NEVER silently fall through to empty guest `localDevices` when `authToken` is present and the cloud call fails.
   - **Never block China mainland (`CN`) IPs** on Cloudflare or Nginx (`block_cn_ip` must remain `false`).
   - Whenever Nginx or WAF rules are modified, immediately verify real desktop client auth (`POST /api/v1/auth/login` with desktop UA) before declaring completion.
3. **Version Discipline & Packaging Sync (Never Reuse Released Versions)**:
   - Every functional, UI, **or hotfix** build that produces new installers (`.exe` / `.apk` / `.ipa`) or pushes to trigger CI MUST first bump the semantic version (at least patch `+1`, e.g., `1.8.4 -> 1.8.5`) across all packages (`app`, `web`, `backend`, `mobile`, `installer`) using `scripts/bump_version.ps1 -Version <x.y.z>`. **NEVER overwrite or reuse an already-built/released version number** so users and testers always clearly see a new version.
   - Before compiling `installer/JubaoDesk.iss` with Inno Setup (`ISCC.exe`), ALWAYS copy the freshly built `app/dist/`, `app/dist-electron/`, and `app/package.json` into `stage_v120/resources/app/` so the installer never ships stale bundles.
4. **Zero-Secret Commits & Anti-Reverse Hardening**:
   - Never commit `.env.local`, server IPs, passwords, API keys (`DEEPSEEK_API_KEY`, `QWEN_API_KEY`, `ANYMAIL_API_KEY`, `JUBAODESK_SECRET`), or SQLite `.db` files. Keep private production values ONLY in gitignored `.env.local` and server `/etc/jubaodesk/platform.env` (`chmod 600`).
   - Production builds for `web/`, `app/`, and `mobile/` MUST keep `sourcemap: false` and `esbuild.drop: ['console', 'debugger']`. Never ship `.js.map` files to production `web-dist` or desktop installers.
   - Electron production windows MUST keep `devTools: Boolean(process.env.VITE_DEV_SERVER_URL)` and block `F12` / `Ctrl+Shift+I`.
5. **Dark-Mode & Form Contrast Guardrail**:
   - Never combine light solid backgrounds (`bg-white`, `bg-blue-50`, `bg-slate-50`) with `dark:bg-gradient-to-*` without also resetting `dark:bg-[#...]` or `dark:bg-transparent` — in Tailwind v4, semi-transparent dark gradients sit on top of the light `background-color` and cause unreadable white-on-white states.
   - Always place OTP "获取验证码" buttons on the right side of the 6-digit verification code input row (never inside the email input row).
6. **Brand Purity & Zero Third-Party Leakage**:
   - Never surface any third-party engine name (`RustDesk`), logo, tray icon, native connection manager popup, or extra desktop shortcut to end users.
   - Keep `hide-cm = 'Y'` and `hide-tray = 'Y'` active, hide native CM popup via pure C# `HideByPids` + CLIXML-safe `CMPID` parser, and show JubaoDesk's own bottom-right transparent edge-docking `SessionHud` (left-side collapse handle) **ONLY on the controlled side**.
7. **Pre-Connect Password Check & Offline Device Blocking (Single Truth Source)**:
   - Always verify passwords BEFORE launching any remote viewer via `POST /api/v1/devices/verify-password` (field `remoteId` + SHA-256 `passwordHash`). Never open a remote viewer that pops up a third-party password dialog.
   - Newly added devices MUST default to `is_online = 0` (offline) unless actively connected on WSS (`isHostWsOnline`). Disconnecting WSS immediately sets `is_online = 0`; heartbeat TTL is `45s`.
   - Both PC (`app/src/components/DevicesView.tsx`) and Mobile (`mobile/src/App.tsx`) MUST render offline devices with a gray "离线" badge and a disabled "设备离线" button — never allow clicking "快速连接" on an offline host.
   - On desktop, never re-introduce an "添加本机" button and always block self-loopback connections (cannot remote control own machine ID).
8. **High-Concurrency & Non-Blocking Backend Discipline**:
   - Never `await lookupGeoIp(ip)` on hot auth paths (`/register`, `/login`, `/heartbeat`); always use non-blocking `getGeoFast(ip, req)` so third-party GeoIP limits (45 req/min) never stall user registration/login.
   - Keep SQLite WAL with `PRAGMA busy_timeout = 8000`, `PRAGMA synchronous = NORMAL`, and `PRAGMA temp_store = MEMORY`. Catch `UNIQUE constraint` races on registration and return friendly `409`.
   - Keep `forgot-password` responses uniform (`200`) for existing and non-existing emails to prevent account enumeration.
   - Never add synchronous disk logging (`fs.appendFileSync`) in high-frequency capture loops (`mobile-host.ts`).
9. **Mobile (Android APK & iOS IPA) Build Guardrails**:
   - In `.github/workflows/build-ios-ipa.yml`, NEVER pass `PRODUCT_BUNDLE_IDENTIFIER=...` on the `xcodebuild` command line — that overrides CocoaPods framework `CFBundleIdentifier`s and causes iOS `DuplicateIdentifier` install failures. Patch ONLY the main `App` target inside `project.pbxproj`.
   - When packaging `Unsigned.ipa`, keep `CODE_SIGNING_ALLOWED=NO` so users can sign with AutoPhone / Sideloadly / AltStore / TrollStore; when Apple Ad-Hoc secrets are present, automatically produce `AdHoc.ipa`.
   - In `MobileRemoteSession.tsx`, always enforce a 10-second first-frame timeout so mobile users never get stuck indefinitely on "正在建立实时画面流".
10. **AI Guardian Agent & Observability**:
    - Keep the 24/7 `AiGuardianAgent` (`backend/ai-guardian.mjs`) running in `server.mjs` with `inspectRequest()` at the HTTP entry, bounded in-memory maps (anti-OOM), WS per-IP connection cap (`MAX_WS_PER_IP = 30`), and dual-LLM failover (`backend/ai-llm.mjs`: DeepSeek primary + Alibaba Qwen fallback).
    - Keep all tests green (`node --test backend/telemetry.test.mjs backend/guardian.test.mjs`) before deploying or pushing.
