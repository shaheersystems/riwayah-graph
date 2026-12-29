# Architecture — Isnad Graph Explorer v1 (`riwayah-graph`)

## Project Objectives (v1)

1. Import structured Hadith datasets.
2. Preserve original Hadith text and source metadata.
3. Extract narrator chains from available source data.
4. Represent ordered transmission chains independently of graph edges.
5. Maintain canonical narrator identities and unresolved identity candidates.
6. Project verified or explicitly unverified chain relationships into HydraDB.
7. Search Hadiths, narrators, books, and chains.
8. Visualize a narrator transmission network interactively.
9. Explore individual narrators, teachers, students, and transmission paths.
10. Compare multiple chains for the same Hadith.
11. Provide data validation, import statistics, and provenance.
12. Run the entire stack locally with one Docker Compose command.

A complete scholarly Hadith grading system is explicitly deferred past v1; v1 builds the data model and infrastructure to support one later.

## Technology Stack & Rationale

- **Frontend (`apps/web`)**: Next.js (App Router), React, strict TypeScript, Tailwind CSS, shadcn/ui, Lucide icons, **Cytoscape.js** (chosen over React Flow for directed network traversal, larger layouts, filtering, node expansion, and path visualization), TanStack Query, Zod.
- **Backend (`apps/api`)**: Node.js, TypeScript, Fastify, Zod request/response validation, Drizzle ORM, OpenAPI documentation, PostgreSQL (primary relational store), **HydraDB** (derived graph projection via Bolt 5.x or HTTP Query API). Fastify is the sole authority for application data access and graph synchronization.
- **Data Ingestion (`ingestion/`)**: Python 3, Pydantic, Pandas only where tabular processing is useful, Arabic normalization utilities, structured parsing and identity-resolution pipeline, CLI commands. Dedicated offline/CLI component — keep it free of an unnecessary Python HTTP server.
- **Infrastructure**: Docker, Docker Compose, PostgreSQL, HydraDB (`ghcr.io/hydra-db/hydradb:latest` configured with local object storage for local development), pnpm workspaces, minimal Turborepo (or plain pnpm workspaces if Turborepo adds needless complexity). Omit Redis unless a concrete v1 requirement justifies it.

## Target Repository Structure

```text
riwayah-graph/
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── styles/
│   └── api/
│       ├── src/
│       │   ├── modules/{hadiths,narrators,chains,graph,search,sources,admin}/
│       │   ├── plugins/
│       │   ├── lib/
│       │   └── server.ts
│       └── tests/
├── packages/
│   ├── contracts/
│   ├── database/
│   │   ├── schema/
│   │   ├── migrations/
│   │   └── seed/
│   ├── graph/
│   │   ├── schema/
│   │   ├── projection/
│   │   └── queries/
│   ├── config/
│   └── ui/
├── ingestion/
│   ├── src/
│   │   ├── adapters/
│   │   ├── parsing/
│   │   ├── normalization/
│   │   ├── identity_resolution/
│   │   ├── validation/
│   │   ├── importers/
│   │   └── cli/
│   ├── tests/
│   └── pyproject.toml
├── data/
│   ├── raw/
│   ├── processed/
│   ├── fixtures/
│   └── manifests/
├── infra/
│   ├── docker/
│   └── scripts/
├── docs/
│   ├── architecture.md
│   ├── data-model.md
│   ├── graph-model.md
│   ├── ingestion.md
│   └── api-and-ui.md
├── .agents/skills/
├── .github/copilot-instructions.md
├── AGENTS.md
├── CLAUDE.md
├── GLOSSARY.md
├── docker-compose.yml
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
├── .env.example
├── .gitignore
└── README.md
```

Adjust details as needed while keeping clear boundaries between frontend, API, relational data model, graph projection, and ingestion pipeline. Do not introduce microservices beyond those boundaries.

## Local Docker Compose Stack

Services: `web`, `api`, `postgres`, `hydradb`, plus an optional `ingestion` CLI profile (`docker compose --profile ingestion run --rm ingestion --help`).

Requirements:
- Health checks, persistent named volumes (`postgres_data`, `hydradb_data`, disposable `hydradb_cache`), environment variable configuration, startup dependency ordering (`postgres` & `hydradb` healthy -> `api` healthy -> `web`), migrations, seed/fixture data, graph synchronization, and sensible local-dev defaults.
- Bootstrap local HydraDB bearer token once before first startup:
  - Windows PowerShell: `.\infra\scripts\init-hydradb-token.ps1`
  - Linux / macOS: `./infra/scripts/init-hydradb-token.sh`
- Primary startup command: `docker compose up --build`.
- Local `hydradb` settings (ports, auth token file, `/healthz` vs `/readyz`) live in [`docs/graph-model.md`](graph-model.md).
- Zero paid cloud dependencies, production credentials, or committed secrets.

## Developer Commands

Root scripts (wired in `package.json`):
- `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`
- `pnpm db:migrate`, `pnpm db:seed`
- `pnpm graph:sync`, `pnpm graph:rebuild`

Python CLI (`ingestion/`): commands for importing datasets, validating source data, extracting chains, resolving narrator candidates, and generating ingestion/data-quality reports. Document exact flags and arguments in `docs/ingestion.md` once implemented.

## Continuous Integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`, with no secrets:

- **JavaScript**: lint, typecheck, build, and tests against PostgreSQL 16. Also fails when the Drizzle schema has changed without a committed migration.
- **Python 3.11 and 3.12**: `ruff check`, `ruff format --check`, and `pytest`.
- **Docker stack**: builds and starts the Compose stack, waits for every health check, and runs the ingestion CLI image.

## Required Automated Test Coverage

1. Source adapter parsing
2. Arabic normalization
3. Chain ordering
4. Identity resolution
5. PostgreSQL constraints
6. HydraDB graph projection (idempotency & rebuild)
7. API responses
8. Graph expansion limits
9. Chain comparison

## Implementation Phases & GitHub Issues

| Phase | Issues | Focus |
|---|---|---|
| Phase 1: Repository & infrastructure | `#1`, `#2`, `#3` | Monorepo, TS/Python tooling, Docker Compose (Postgres + HydraDB), Drizzle schema/migrations/seed |
| Phase 2: Data ingestion | `#4`, `#5`, `#6`, `#7` | Dataset audit & Pydantic contract, Arabic normalization/adapters/extraction, identity resolution, idempotent importer/CLI/quality report |
| Phase 3: Graph projection | `#8`, `#9` | HydraDB client/schema/sync/rebuild, bounded OpenCypher/GraphBLAS traversal queries |
| Phase 4: Backend | `#10`, `#11`, `#12` | Shared Zod contracts & Fastify/OpenAPI shell, core read endpoints, graph/admin/identity-merge endpoints |
| Phase 5: Frontend | `#13`, `#14`, `#15`, `#16`, `#17` | Next.js/shadcn/RTL shell, Cytoscape.js Graph Explorer, Hadith Library/Details, Narrators/Identity Review, Chains Comparison & Data Quality |
| Phase 6: Hardening | `#18` | End-to-end Docker verification, full test pass, RTL/a11y audit, complete repository documentation |

Do not stop after generating scaffolding or a design mockup.

## v1 Definition of Done

1. A developer can clone the repository.
2. Run Docker Compose (`docker compose up --build`).
3. Import a real supported dataset.
4. Query Hadiths and narrators through the API.
5. Open the graph explorer.
6. Search for a narrator.
7. Visualize their known transmission relationships.
8. Expand teachers and students.
9. Open a Hadith and inspect its original chain.
10. Compare two chains.
11. Inspect the evidence behind a relationship.
12. Review unresolved narrator identities.
13. Rebuild the HydraDB graph from PostgreSQL.
14. Run automated tests.
15. Understand the entire architecture through repository documentation.
