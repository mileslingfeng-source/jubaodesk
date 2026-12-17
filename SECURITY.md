# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **JubaoDesk**, please do **not** open a public GitHub issue. Instead, report it privately via GitHub Security Advisories or contact the maintainers directly with:

1. Affected component (`backend/`, `app/`, or `web/`) and version.
2. Minimal reproduction steps or Proof of Concept.
3. Suggested mitigation (if available).

## Security Design Highlights

- **Zero-Exposure Consumer UI**: Desktop and public web UIs never expose infrastructure endpoints, relay keys, or administrative links.
- **Hidden Admin Console**: The operator console is detached from all public navigation and uses a configurable route hash (`VITE_ADMIN_HASH`).
- **Auth & Brute-Force Protection**: Scrypt password hashing, `token_version` session revocation on password change/reset, 10-failure IP+account rate limiting, and SHA-256 hashed 6-digit email OTP with 5-attempt lockout.
- **Zero-Trust Telemetry PII Scrubbing**: Sensitive fields (`password`, `token`, `authorization`, `cookie`, `api_key`, `email`, `phone`, `id_card`) are redacted to `[REDACTED]` before leaving process memory.
