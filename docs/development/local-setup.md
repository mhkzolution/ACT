# Local setup

1. Use Node.js 26.
2. Copy `.env.example` to `.env`.
3. Start PostgreSQL with `docker compose up -d`. The data volume mounts at `/var/lib/postgresql`.
4. Run `pnpm install`.
5. Run `pnpm db:migrate`.
6. Run `pnpm dev`.

`.env` is gitignored. The values in `.env.example` are localhost placeholders.
