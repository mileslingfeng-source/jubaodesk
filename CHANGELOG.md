# Changelog — JubaoDesk

All notable releases, architectural milestones, and security hardening changes for **JubaoDesk** are documented here so any engineer or AI session can immediately understand the current production state without regressions.

---

## [v1.9.3] — 2027-01-01 (Weak-Network Resilience & Zero-Dead-Zone Mobile Clicks)

### Fixed & Optimized
- **Eliminated Weak-Network Connection Timeout Race (`mobile/src/components/MobileRemoteSession.tsx`, `app/electron/mobile-host.ts`)**:
  - Added a 4.5s mobile WebRTC first-frame watchdog that proactively sends `webrtc_fallback` and switches to the compatible JPEG stream before the 15s total connection timeout (and aligned PC `webrtcFallbackTimer` to 4.5s), preventing weak-network handshakes from prematurely hitting the 10s error screen.
  - Added 12s half-open WebSocket liveness detection with automatic ticket refresh & reconnect when 4G/Wi-Fi drops silently.
- **Fixed Unresponsive Taps Under Packet Loss (`mobile/src/components/MobileRemoteSession.tsx`)**:
  - Gated WebRTC DataChannel input routing on live ICE health (`connected`/`completed`) and `bufferedAmount < 4096`; whenever WebRTC stalls or degrades, clicks/hotkeys/moves instantly fail over to the reliable WSS channel instead of disappearing into a stalled SCTP buffer.
  - Widened tap drift tolerance (`7px -> 14px`) and tap duration ceiling (`300ms -> 460ms`, seamlessly meeting `480ms` long-press right-click) to eliminate the 300–480ms click dead zone.

---

## [v1.9.2] — 2026-12-29 (Recent Connections Offline Badge & iOS Podspec Fix)

### Fixed & Improved
- **Recent Connections Offline Status (`app/src/components/RemoteView.tsx`)**: Added live 15-second device status sync for the "最近的连接" cards — offline devices now display a clear gray `已离线` small badge + status dot and disable click-to-connect, while mobile targets render the `Smartphone` icon.
- **iOS Capacitor Podspec Name Fix (`mobile/plugins/jubaodesk-ios-host/JubaodeskIosHost.podspec`)**: Renamed podspec file and `s.name` from `JubaoDeskIosHost` to `JubaodeskIosHost` to match Capacitor 6's auto-derived pod name from `jubaodesk-ios-host`.

---

## [v1.9.1] — 2026-12-28 (Zero-PowerShell Native Win32 Engine & Anti-AV False-Positive Fix)

### Fixed & Hardened
- **Eliminated All `powershell.exe -EncodedCommand` & `Add-Type` Spawns (`app/electron/win32-native.ts`, `main.ts`, `engine.ts`, `mobile-host.ts`)**:
  - Replaced the 1.2s PowerShell CM-hiding poller, remote window title sanitizer, UAC elevation fallback, and Win32 mouse/keyboard input helper with pure in-process Win32 API calls via `koffi` (`CreateToolhelp32Snapshot`, `NtQueryInformationProcess(ProcessCommandLineInformation)`, `EnumWindows`, `ShowWindow`, `SetWindowTextW`, `ShellExecuteExW`, `SetCursorPos`, `mouse_event`, `keybd_event`).
  - Completely eliminates `powershell.exe` / `conhost.exe` child process churn, Windows PowerShell Event ID 400 log spam, and 360 / antivirus "PowerShell malicious command" false positives.

---

## [v1.9.0] — 2026-12-27 (PC Control Mobile: Android Full Control & iOS ReplayKit Host)

### Added
- **Multi-Platform Device Schema & WSS Relay (`backend/db.mjs`, `backend/server.mjs`, `backend/ws-relay.mjs`, `backend/mobile-control.test.mjs`)**:
  - Added idempotent `device_type` (`'windows' | 'android' | 'ios'`) columns on `devices` and `device_auth_hashes`, unified `normalizeDeviceType`, and returned `targetType` from `POST /api/v1/devices/verify-password` and `deviceType` from `/api/v1/devices` & `/api/v1/admin/devices`.
  - Extended `/ws/mobile` `role=host` query with `deviceType` and included `hostType` in controller `connected` handshake, transparently relaying PC-to-mobile `tap`/`long_press`/`swipe`/`nav`/`pointer_hint`/`text`/`quality_change`/`webrtc_*` commands while preserving 100% backward compatibility with `v1.8.8`.
- **Desktop Phone Controller Window & Auto-Routing (`app/electron/main.ts`, `app/electron/preload.ts`, `app/src/components/PhoneRemoteViewer.tsx`, `app/src/components/DevicesView.tsx`)**:
  - Auto-routed `android` / `ios` targets in `connectRemoteSession` to a dedicated `BrowserWindow` (`?view=phone-viewer`, DevTools/F12 disabled in production) without launching the PC engine, and added `Smartphone` icons + `Android`/`iOS` badges in `DevicesView`.
  - Built `PhoneRemoteViewer` with WebRTC H.264 (with `pendingIce` queue, `playoutDelayHint = 0`, 4s ICE `disconnected` fallback) + Canvas JPEG Frame-ACK fallback, `HD`/`兼容` channel badge, FPS/RTT telemetry, quality switch, 0°/90° rotation, PNG screenshot, Android full touch/scroll/7-key nav/text input, and iOS real-time red laser guidance.
- **Android Root-Free Host Plugin & Mobile Host Panel (`mobile/plugins/jubaodesk-android-host/`, `mobile/src/components/MobileHostPanel.tsx`, `mobile/src/lib/hostIdentity.ts`)**:
  - Packaged native Capacitor 6 plugin with `RemoteAccessibilityService` (tap, long press, swipe, nav, text/key injection) and foreground `ScreenCaptureService` (`MediaProjection` + `VirtualDisplay` + `ImageReader` + OkHttp persistent WSS with Frame-ACK flow control).
  - Added persistent 9-digit mobile device ID, `hostSecret`, random/fixed password, 30s cloud heartbeat + auto `sync-self`, and left-aligned `控电脑 / 手机被控` switcher in the mobile Remote tab.
- **iOS ReplayKit Broadcast Extension, Laser Overlay & CI Mounting (`mobile/plugins/jubaodesk-ios-host/`, `mobile/ios-extension/BroadcastUpload/`, `mobile/src/components/IosLaserOverlay.tsx`, `scripts/ios_add_broadcast_extension.rb`, `.github/workflows/build-ios-ipa.yml`)**:
  - Built low-memory (<50MB) native `SampleHandler` (`CIContext` reuse + `URLSessionWebSocketTask` + Darwin notifications) and `JubaoDeskIosHost` Capacitor plugin (`RPSystemBroadcastPickerView` picker + App Group state sharing) paired with full-screen non-blocking `IosLaserOverlay`.
  - Added `ios_add_broadcast_extension.rb` to automatically embed `BroadcastUpload.appex` into `Unsigned.ipa` (and into `AdHoc.ipa` when `APPLE_EXT_PROVISION_PROFILE_BASE64` is configured) without modifying CocoaPods targets.

---

## [v1.8.8] — 2026-12-27 (WebRTC SDP RTX Fix, Channel Badge & Input Pre-Warm)

### Fixed & Optimized
- **WebRTC SDP Bitrate Boost Safety (`app/electron/webrtc-host.html`)**: Restricted `boostSdpBitrate` strictly to real video codec payload types (`H264`/`VP8`/`VP9`/`AV1`), skipped RTX/RED/FEC `apt=` lines, removed overly aggressive `x-google-min-bitrate=1200`, and added automatic fallback to native `offer` if `setLocalDescription(boostedOffer)` throws.
- **Transport Channel Visibility (`mobile/src/components/MobileRemoteSession.tsx`)**: Added a compact `HD` (emerald, WebRTC hardware video) / `兼容` (amber, JPEG fallback) badge to the left of FPS in the top-left status pill so users and testers can immediately verify active hardware decoding on device.
- **Zero First-Click Compile Lag (`app/electron/mobile-host.ts`)**: Pre-warmed the persistent Win32 PowerShell input helper 1.5 seconds after WSS handshake so the first mobile click executes immediately without waiting for `Add-Type` compilation.

---

## [v1.8.7] — 2026-12-27 (Razor-Sharp Desktop Text & Zero-Delay Input)

### Fixed & Optimized
- **WebRTC Sharpness & Native Resolution (`app/electron/webrtc-host.html`)**:
  - Switched `vTrack.contentHint` from `'motion'` to `'detail'` (Chromium screen-content coding for crisp desktop text/UI) and `degradationPreference` from `'maintain-framerate'` to `'maintain-resolution'` so WebRTC never blurs text down to low resolution under high RTT.
  - Raised capture ceiling from `1920×1200` to `2560×1440` native resolution (30 FPS, `auto: 4 Mbps`, `best: 8 Mbps`) and injected SDP `x-google-min-bitrate` / `x-google-start-bitrate=3500` so frame #1 renders razor-sharp immediately.
- **Zero-Delay Click & Fast Unordered Mouse Move (`mobile/src/components/MobileRemoteSession.tsx`, `app/electron/webrtc-host.html`)**:
  - Removed the artificial 220ms single-tap debounce delay so taps emit left-clicks immediately (0ms added delay; two rapid taps trigger native Windows double-click).
  - Added an unreliable zero-retransmit `input-fast` DataChannel (`ordered: false, maxRetransmits: 0`) for 60Hz mouse movement (eliminating head-of-line blocking) and configured `playoutDelayHint = 0` / `jitterBufferTarget = 0` on the iOS/Android video receiver.

---

## [v1.8.6] — 2026-12-27 (WebRTC Hardening & Stability)

### Fixed & Hardened
- **WebRTC DataChannel Input Whitelist (`app/electron/mobile-host.ts`)**: Enforced strict `INPUT_EVENT_TYPES` whitelist (`move`, `click`, `mousedown`, `mouseup`, `wheel`, `hotkey`, `text`) on `handleRemoteInput`, blocking any control/signaling message injection over DataChannel.
- **Race & Fallback Lifecycle Hardening (`app/electron/mobile-host.ts`, `app/electron/webrtc-host.html`, `mobile/src/components/MobileRemoteSession.tsx`)**:
  - Guarded `desktopCapturer.getSources` with generation counter (`wgcGeneration`) and restricted `frame_ack` WGC scheduling strictly to active JPEG fallback sessions.
  - Added 4-second ICE `disconnected` grace timer on both PC and mobile for smooth fallback to JPEG on transient network drops, and ensured `closeWebRtc()` fully tears down `RTCPeerConnection`/`RTCDataChannel` when binary fallback frames arrive.
  - Bound `<video onresize>` for dynamic resolution updates and constrained `<video>` with `max-h-dvh max-w-screen object-contain` to prevent viewport overflow on iOS WKWebView.

---

## [v1.8.5] — 2026-12-27 (WebRTC H.264 Hardware Streaming)

### Added & Upgraded
- **WebRTC H.264/VP8 Hardware-Accelerated Mobile Remote (`app/electron/webrtc-host.html`, `webrtc-preload.ts`, `mobile-host.ts`, `main.ts`)**:
  - Replaced legacy MJPEG-over-TCP polling with Electron Chromium native `getUserMedia(desktop)` (DXGI/WGC hardware capture) -> hardware H.264/VP8 inter-frame encoder -> UDP ICE P2P / TURN transport (`backgroundThrottling: false`), achieving 30–60 FPS and sub-second latency while cutting idle bandwidth to ~0 KB/s.
  - Added ordered `RTCDataChannel` for low-latency touch/mouse/keyboard input and live bitrate/resolution switching (`speed: 950kbps`, `auto: 2.2Mbps`, `best: 4.5Mbps`) without disconnecting the stream.
  - Kept Frame-ACK JPEG fallback (auto-triggered if ICE fails within 6s) for 100% reliability on restricted networks.
- **Mobile Hardware `<video>` Decoder (`mobile/src/components/MobileRemoteSession.tsx`)**:
  - Preserved the clean immersive landscape UI (draggable FAB, pinch-zoom/pan, edge auto-pan, minimal status pill) while switching the render surface to native `<video autoPlay playsInline muted>` (iOS VideoToolbox / Android MediaCodec hardware decode) with real-time `RTCPeerConnection.getStats()` FPS & RTT telemetry.
- **Self-Hosted `coturn` STUN/TURN & Dynamic HMAC-SHA1 Credentials (`backend/server.mjs`, `backend/ws-relay.mjs`)**:
  - Deployed `jubaodesk-turn` (`coturn/coturn`) on UDP/TCP `3478` with RFC 5766 time-limited HMAC-SHA1 credentials injected dynamically via `/ws/mobile` signaling (`connected` / `session_start`), keeping zero IPs or secrets in source code.

---

## [v1.8.4] — 2026-12-26

### Security & Backend (`backend/`)
- **Telemetry LFI/OOM & Secret Sanitization**: Restricted local code snippet extraction strictly to `jubaodesk-backend` within `backend/` (`fs.realpathSync`, `.mjs/.js`, `<= 512 KB`, sanitized output); added `hostsecret`/`ticket` redaction to `telemetry-core.mjs`.
- **Trusted Proxy IP & Auth Session Revocation**: Unified `getClientIp` (trust proxy headers only from loopback, gate `cf-connecting-ip` behind `TRUST_CF_HEADER`); upgraded `getAuthUser` to fail-closed (`jti` + `token_version`); added `POST /api/v1/auth/logout`; revoked all user sessions on password reset/account disable; unified `reset-password` invalid email/code to `400 INVALID_CODE`; extended revoked session retention to 15 days.
- **IDOR, Heartbeat/WSS Spoofing & Resilience**: Enforced `device_groups.user_id` ownership across `POST/PUT/batch` device endpoints; hardened `/api/v1/devices/heartbeat` and `verifyHostAuth` against host spoofing; locked WSS session `mode` to server-issued `rec.mode`; added `MAX_FRAME_BYTES` / gzip output cap / bounded caches / `rowid` DB inspector with secret masking / sanitized 5xx errors; added `backend/security.test.mjs` (14/14 backend tests passing).

### Mobile Immersive Remote & UX (`mobile/`)
- **Immersive Full-Screen Remote (`MobileRemoteSession.tsx`)**: Removed permanent top/bottom bars, integrated `@capacitor/status-bar` & `@capacitor/screen-orientation` one-tap landscape/portrait toggle, added draggable auto-snapping translucent FAB with expandable control drawer, 1.0x–4.0x pinch-zoom/pan/edge-auto-pan/two-finger-tap-right-click gesture state machine, and seamless quality switching via fresh ticket reconnect.
- **Auth & Device Sync Hardening**: Preserved refreshed JWT after password change (`handleChangePassword`), lifted device/session pagination limits (`pageSize=100/50`), cleared sensitive state on `401` with `authEpochRef` anti-race guard, surfaced `mobileReady` badge, added 15s `AbortController` timeout, Android hardware back-button handling, and disabled `allowMixedContent` / `cleartext`.

### Desktop Client (`app/`)
- **Controlled-Side HUD & Pre-Connect Safety**: Fixed `openSessionHud` binding to `hudWindow.webContents` and stopped polling from killing mobile-controlled HUD; unified tray recent-connect through `connectRemoteSession` with `429` rate-limit blocking; stopped non-auth WAF/CDN `403` responses from logging users out; wired `refreshPwdAfterSession` to controlled-side session end hooks.
- **Stability & Anti-Leakage**: Sanitized engine error strings and RunAs arguments; removed hardcoded fallback device ID; atomic `saveStore` temp files + `safeStorage` preservation; added `powerMonitor` wake `mobileHost.reconnectNow()` + WS keepalive/frame caps; enabled `minify` + `drop: ['console', 'debugger']` in `build-electron.mjs`; fixed dark-mode button contrast and telemetry opt-in/domain-first routing.

### Web Portal, Admin Console & CI/CD (`web/`, `.github/`, `scripts/`)
- **Admin Isolation & Stability**: Lazy-loaded `AdminPortal` into an independent async chunk and stripped `location.hash` from telemetry; fixed `AdminPagination` / `AiGuardianPanel` crash & chat history duplication; locked `block_cn_ip` as read-only "中国大陆 IP 全量放行"; added 300ms debounced per-tab admin loading, custom confirmation modals, logout revocation, and `SiteHeader` logged-in state.
- **CI/CD & Packaging Discipline**: Removed hardcoded secret literals from `ci.yml` in favor of generic secret regexes covering `mobile/src`, added full backend tests + 3-platform `tsc --noEmit` + zero-`.map` assertions; synced Android/iOS workflow versions automatically from `mobile/package.json`; hardened `scripts/bump_version.ps1` and `scripts/release_gate.ps1`.

---

## [v1.8.2 + AI Guardian LLM] — 2026-12-25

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
