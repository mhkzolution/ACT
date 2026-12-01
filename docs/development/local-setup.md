# Local setup

1. Use Node.js 26.
2. Copy `.env.example` to `.env`.
3. Start PostgreSQL and Redis with `docker compose up -d`. PostgreSQL data mounts at `/var/lib/postgresql`. Redis publishes port `6379` with AOF and RDB. Login returns HTTP 503 until Redis is `READY`. Staging and production Redis, TLS, ACL, proxy CIDRs, and HMAC secrets are environment-specific and are listed in `docs/architecture/phase-1-authentication-policy.md`. Do not invent them.
4. Run `pnpm install`.
5. Run `pnpm db:migrate`.
6. Run `pnpm dev`.

`.env` is gitignored. The values in `.env.example` are localhost placeholders.
