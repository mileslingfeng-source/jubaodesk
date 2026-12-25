# Changelog — JubaoDesk

All notable releases, architectural milestones, and security hardening changes for **JubaoDesk** are documented here so any engineer or AI session can immediately understand the current production state without regressions.

---

## [v1.8.2 + AI Guardian LLM] — 2026-12-25 (Current Production)

### Added
- **24/7 AI Security & Ops Guardian Agent (`backend/ai-guardian.mjs`)**:
  - Permanent 30-second patrol daemon monitoring host CPU load, memory pressure, SQLite DB/WAL size, active WSS hosts, 1h registration/login-failure rates, and open telemetry issues.
  - Real-time HTTP edge guard (`inspectRequest`) with O(1) active IP ban cache, honeypot scanner auto-ban (`/.env`, `/.git`, `/wp-*`, `.php`, SQLi/XSS), per-IP sliding-window flood guard, and whitelist protection (`127.0.0.1` + operator whitelist).
  - Anti-registration-flood & anti-spam controls: disposable email domain blocker (20+ temporary mail domains), per-IP 24h registration cap, global per-minute OTP circuit breaker, and one-click self-heal (expired ban/OTP/revoked-session cleanup + passive SQLite WAL checkpoint).
- **Dual-Model LLM Failover Engine (`backend/ai-llm.mjs`)**:
  - Primary **DeepSeek (`deepseek-chat`)** + hot-standby **Alibaba Qwen (`qwen-plus`)** with automatic failover and zero-secret env loading (`/etc/jubaodesk/platform.env`).
  - Admin APIs: `POST /api/v1/admin/guardian/ai-analyze` (structured P0/P1/P2 risk & ops report persisted to `guardian_llm_reports`) and `POST /api/v1/admin/guardian/chat` (context-aware multi-turn ops & security console).
- **Admin Portal "AI 守护中心" Command Center (`web/src/components/AiGuardianPanel.tsx`)**:
  - Live 0–100 security health score, host/DB/WSS telemetry strip, one-click deep scan / self-heal / high-defense mode toggle, DeepSeek+Qwen status badge, LLM analysis report card, interactive AI Ops Chat tab, paginated IP ban manager, action audit log, and live policy editor.
- **Automated Guardian Unit Tests (`backend/guardian.test.mjs`)**: Full coverage for honeypot auto-ban, whitelist exemption, unban, disposable email block, patrol, and self-heal (8/8 tests passing alongside `telemetry.test.mjs`).

### Fixed & Hardened
- **High-Concurrency Bottlenecks**: Replaced blocking `await lookupGeoIp(ip)` on `/register` and `/login` with non-blocking `getGeoFast(ip, req)`; added SQLite `busy_timeout=8000`, `synchronous=NORMAL`, `temp_store=MEMORY`; handled concurrent `UNIQUE` registration races with clean `409`; added bounded eviction for `geoCache`/`loginFailMap`/`verifyFailMap`; added `MAX_WS_PER_IP = 30` in `backend/ws-relay.mjs`.
- **Nginx Edge Rate Limiting**: Deployed `/etc/nginx/conf.d/jubaodesk-ratelimit.conf` (`jubaodesk_auth`: 10r/m burst 12; `jubaodesk_api`: 30r/s burst 60; `jubaodesk_conn`: 40 concurrent connections/IP).
- **Anti-Reverse Engineering (REA)**: Disabled production `sourcemap: false` and stripped `console`/`debugger`/comments across `web/`, `app/`, and `mobile/`; disabled Electron DevTools shortcuts (`F12`, `Ctrl+Shift+I`) in production; verified zero `.map` files in production `web-dist`.
- **Anti-Enumeration & Minimal Disclosure**: Unified `forgot-password` responses to `200` to prevent email enumeration; sanitized AnyMail send errors before returning to clients.

---

## [v1.8.2] — 2026-12-23
- **Real-Time Offline Truth Source & Offline Connect Blocking**:
  - New devices default to `is_online = 0` unless connected on WSS; WSS disconnect marks host offline immediately; heartbeat TTL tightened to `45s`.
  - PC (`DevicesView.tsx`) and Mobile (`mobile/src/App.tsx`) disable connect buttons ("设备离线") for offline devices and block offline targets in recent connections & manual connect.
- **Desktop Stability & Stream Timeout**:
  - Removed synchronous disk logging from `mobile-host.ts` capture loop; added 10-second first-frame timeout in `MobileRemoteSession.tsx`.
  - Rebuilt and verified full standalone `JubaoDesk-Setup-1.8.2-x64.exe`, `JubaoDesk-1.8.2.apk`, and 365-day signed `JubaoDesk-1.8.2-Signed.ipa`.

## [v1.8.1] — 2026-12-23
- **End-to-End Mobile-to-PC Live Remote Control**:
  - Built zero-dependency RFC 6455 WSS relay (`backend/ws-relay.mjs`) proxied at `wss://desk.agentsai.top/ws/mobile`, authenticated via 120s short-lived `sessionTicket` issued by `/api/v1/devices/verify-password`.
  - Added PC live desktop streamer & Win32 input executor (`app/electron/mobile-host.ts`: WGC/DXGI primary + GDI+ fallback JPEG frames, mouse move/left/double/right/wheel, PC hotkeys, clipboard text paste).
  - Upgraded `MobileRemoteSession.tsx` to render live desktop frames with FPS/latency telemetry, Touchpad/Direct-Touch toggle, long-press right-click, two-finger scroll, and PC shortcut dock.
- **iOS CI Fix**: Fixed `build-ios-ipa.yml` so `xcodebuild` no longer overrides CocoaPods framework `CFBundleIdentifier`s (eliminating `DuplicateIdentifier` iOS install error).

## [v1.8.0] — 2026-12-23
- **Android & iOS Mobile Client (`mobile/`)**: React 19 + Vite 6 + Tailwind 4 + Capacitor 6 mobile app with 4-tab native shell (`远程` / `设备` / `账号` / `设置`), cloud device sync, AnyMail OTP auth, dark/light theme, and GitHub Actions CI workflows (`build-android-apk.yml`, `build-ios-ipa.yml`).

## [v1.7.0 – v1.7.3] — 2026-12-22
- **Controlled-Only Transparent HUD & Native CM Suppression**: Bottom-right transparent `SessionHud` with left-side collapse handle shown strictly on controlled host; pure C# `HideByPids` + CLIXML-safe `CMPID` parser hides native engine CM popup reliably.
- **Pre-Connect Password Verification**: Constant-time SHA-256 pre-check (`POST /api/v1/devices/verify-password`) with 429 brute-force lockout and `hostSecret` anti-poisoning; recent-connect auto-resolves saved `quickPassword` with password modal fallback.

## [v1.4.0 – v1.6.1] — 2026-12-17 – 2026-12-19
- **Brand Purity & Adaptive Full-Screen**: Complete scrub of third-party names/icons/shortcuts; multicolor brand logo embedded in PE icon & taskbar `AppUserModelId`; default `view_style=adaptive` + full-screen scaling.
- **TeamViewer/ToDesk 50-Point Audit**: Added Settings module (FPS/codec/proxy/security), active session kick, connection reports, favorites, batch ops, `powerMonitor` wake reconnect, self-loopback block, multi-device lossless cloud sync, dark-mode contrast fix, and OTP button relocation.

## [v1.2.2 – v1.3.1] — 2026-12-16 – 2026-12-17
- **Platform Launch & Open-Source Prep**: Standalone bright white/blue website + hidden admin console, AnyMail Cloud v2.3 email OTP registration/reset, AI-Native Telemetry (`telemetry-core.mjs` / `telemetry-db.mjs`), Growth/Traffic/Security Data Center, Desktop User-Agent WAF compatibility fix, and Telegram community integration (`https://t.me/jubaodesk`).
