# Contributing to JubaoDesk

Thank you for your interest in contributing to **JubaoDesk**!

## Development Workflow

1. Fork the repository and create a feature branch from `main`.
2. Copy `.env.example` to `.env` (for `backend/`) and `app/.env.local` (for desktop builds). Never commit real credentials or `.db` files.
3. Run checks before opening a Pull Request:
   ```bash
   node --test backend/telemetry.test.mjs
   cd web && npm ci && npm run build
   cd ../app && npm ci && npm run build
   ```
4. Follow minimal, surgical diffs and keep consumer UI completely free of internal server/infrastructure jargon.
