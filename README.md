# riwayah-graph (Isnad Graph Explorer v1)

Source-traceable Hadith transmission-chain knowledge graph for exploring narrators, comparing ordered transmission chains, inspecting evidence, and reviewing unresolved identities.

- **Authoritative relational store:** PostgreSQL (`postgres:16-alpine`)
- **Derived, rebuildable graph projection:** HydraDB (`ghcr.io/hydra-db/hydradb:latest`)
- **API:** Fastify + TypeScript (`apps/api`, port `4000`)
- **Web:** Next.js App Router (`apps/web`, port `3000`)
- **Ingestion CLI:** Python 3.11+ offline pipeline (`ingestion/`, optional Docker profile)

## Local Development (Docker Compose)

No cloud accounts, paid services, or committed secrets are required.

### 1. Bootstrap the local HydraDB auth token

HydraDB mounts a read-only bearer token file at `/run/secrets/auth-token`. Run the idempotent bootstrap script once before your first `docker compose up --build` (re-running it keeps your existing token intact):

**Windows (PowerShell):**

```powershell
.\infra\scripts\init-hydradb-token.ps1
```

**Linux / macOS:**

```sh
./infra/scripts/init-hydradb-token.sh
```

This creates `.hydradb/auth-token` (ignored by git). Optional environment overrides can be placed in a local `.env` copied from `.env.example`, though defaults work out of the box. If a local PostgreSQL service already binds host port `5432`, set `POSTGRES_PORT=5433` in `.env` (or in your shell); internal container networking still uses `postgres:5432`.

### 2. Validate and start the stack

```powershell
docker compose config
docker compose up --build -d
docker compose ps
```

All four core services (`postgres`, `hydradb`, `api`, `web`) wait on upstream health checks and reach `healthy`:

| Service | Host Endpoint (loopback only) | Health / Readiness Check |
|---|---|---|
| `postgres` | `127.0.0.1:5432` | `pg_isready` |
| `hydradb` | Bolt `127.0.0.1:7687`, HTTP `127.0.0.1:8443`, Admin `127.0.0.1:9090` | `GET /healthz` (`8443`, returns `{"status":"ok"}`) and `GET /readyz` (`9090`, HTTP `200` empty body) |
| `api` | `http://127.0.0.1:4000` | `GET /health` |
| `web` | `http://127.0.0.1:3000` | `GET /` |

Verify HydraDB directly from the host:

```powershell
curl.exe -fsS http://127.0.0.1:8443/healthz
curl.exe -fsS -o NUL -w "%{http_code}\n" http://127.0.0.1:9090/readyz
```

### 3. Create the schema and load fixture data

With `postgres` running, from the host:

```powershell
pnpm install
pnpm db:migrate
pnpm db:seed
```

Both commands are safe to re-run. The seed is synthetic data labelled `[FIXTURE]`, not real or verified Hadith records. If you changed `POSTGRES_PORT`, set `DATABASE_URL` to match.

### 4. Stop, persist, or reset local data

- Stop containers while **preserving** PostgreSQL and HydraDB volumes:
  ```powershell
  docker compose down
  ```
- Stop containers and **wipe** all local database/graph volumes for a clean slate:
  ```powershell
  docker compose down -v
  ```

### 5. Optional ingestion CLI container

The Python ingestion CLI (`riwayah-ingest`) is defined under the optional `ingestion` profile so it does not run as a daemon during `docker compose up`:

```powershell
docker compose --profile ingestion run --rm ingestion --help
```

## Architecture & Reference Docs

- [`AGENTS.md`](AGENTS.md) — system boundaries, invariants, and execution rules
- [`GLOSSARY.md`](GLOSSARY.md) — canonical domain terminology
- [`docs/architecture.md`](docs/architecture.md) — monorepo layout, local stack, and phase roadmap
- [`docs/data-model.md`](docs/data-model.md) — PostgreSQL relational schema
- [`docs/graph-model.md`](docs/graph-model.md) — HydraDB graph projection and dialect rules
- [`docs/ingestion.md`](docs/ingestion.md) — Python ingestion pipeline
- [`docs/api-and-ui.md`](docs/api-and-ui.md) — Fastify API and Next.js UI design
