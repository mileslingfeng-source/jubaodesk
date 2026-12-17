# AGENTS.md — JubaoDesk Production Engineering Guardrails

1. **Audience Isolation (Consumer vs. Operator)**:
   - Never expose raw HTML error pages (`<html>`, `nginx`, `cloudflare`), stack traces, server IPs, relay keys, or admin console links in consumer-facing desktop or website UI.
   - All non-JSON or 4xx/5xx HTTP failures in `app/electron/engine.ts` and `web/src/` must map through a user-friendly message sanitizer before reaching UI state.
2. **WAF / Anti-Bot Compatibility**:
   - Every outbound HTTP/HTTPS request from Electron (`backendFetch`, `telemetry.ts`) MUST explicitly send a non-empty `User-Agent` header (`JubaoDesk-Desktop/<version>`). Empty User-Agent requests are hard-blocked (`403`) at the Nginx edge.
   - Whenever Nginx or WAF rules are modified, immediately verify real desktop client auth (`POST /api/v1/auth/login` with desktop UA) before declaring completion.
3. **Version Discipline**:
   - Every functional or UI release MUST bump the semantic version across all packages using `scripts/bump_version.ps1 -Version <x.y.z>` and rebuild the installer before delivery.
4. **Zero-Secret Commits**:
   - Never commit `.env.local`, server IPs, passwords, API keys, or SQLite `.db` files. Keep private production values in gitignored `.env.local` and `/etc/jubaodesk/platform.env`.
