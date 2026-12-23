# AGENTS.md

`riwayah-graph` (Isnad Graph Explorer v1) is a source-traceable Hadith transmission-chain knowledge graph for exploring narrators, comparing ordered transmission chains, inspecting evidence, and reviewing unresolved identities. It is a real, end-to-end application — build the infrastructure for future scholarly grading, and defer the grading system itself beyond v1.

## System Boundaries

- **`apps/web` (`@riwayah/web`)** — Next.js App Router, React, strict TypeScript, Tailwind CSS, shadcn/ui, Lucide, Cytoscape.js, TanStack Query, Zod.
- **`apps/api` (`@riwayah/api`)** — Node.js, TypeScript, Fastify, Zod, OpenAPI. Sole authority for application data access and graph synchronization.
- **`packages/*`** — `@riwayah/contracts` (shared Zod contracts), `@riwayah/database` (Drizzle ORM PostgreSQL schema/migrations/seed), `@riwayah/graph` (HydraDB client/projection/queries), `@riwayah/config` (shared TS/Biome configs), `@riwayah/ui` (shared UI utilities/primitives).
- **`ingestion/` (`riwayah-ingestion`)** — Python 3.11+, Pydantic v2, optional Pandas, Arabic normalization, adapters, identity resolution, and `riwayah-ingest` CLI. Dedicated offline/CLI pipeline; omit any Python HTTP server.
- **Data stores** — PostgreSQL is the **authoritative** relational store. HydraDB ([https://hydradb.com/#Architecture](https://hydradb.com/#Architecture)) is a **derived, rebuildable** graph projection.
- **Local stack** — Docker Compose runs `web`, `api`, `postgres`, and `hydradb` locally via `docker compose up --build`. Add Redis only when a concrete v1 requirement justifies it.

## Commands

- **JS/TS monorepo (pnpm + Turborepo):** `pnpm install`, `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm format`.
- **Database & graph:** `pnpm db:migrate`, `pnpm db:seed`, `pnpm graph:sync`, `pnpm graph:rebuild`.
- **Python (`ingestion/`):** create venv via Python 3.11+/3.12 (`python -m venv ingestion/.venv`), install `pip install -e "ingestion[dev]"`, then run `pytest`, `ruff check .`, and `riwayah-ingest --help`.

## Non-Negotiable Invariants

1. **Preserve originals verbatim** — Store original Arabic text, English text, narrator spellings, and source identifiers untouched; place normalized or extracted values in separate columns.
2. **Order chains explicitly** — Reconstruct Isnads from `chain_narrators.position` in PostgreSQL rather than alphabetical sorting or graph traversal.
3. **Allow homonymous narrators** — Keep narrator names non-unique (distinct historical individuals share names). Resolve identities via exact normalized aliases and structured metadata; leave ambiguous or uncertain mentions explicitly `unresolved` with scored candidates. Use fuzzy similarity only for candidate discovery (never auto-merge) and keep embeddings out of primary resolution.
4. **Trace every mutation and link** — Retain `chain_id` and `evidence_reference` on `transmission_edges` and graph edges. Record a recoverable snapshot in `narrator_merge_audit` for every manual narrator merge and re-sync HydraDB.
5. **Label provenance honestly** — Tag automated chain extraction as automated and unverified; present real imported data rather than mock records or fabricated counts. Keep AI out of inventing or silently correcting Isnads, and keep graph connectivity separate from authenticity grading.
6. **Keep writes idempotent and reads bounded** — Re-running imports, seeds, or HydraDB sync produces identical state without duplicate rows or parallel edges. Enforce depth, node, and edge limits on every graph query and endpoint.
7. **Run locally with zero secrets** — Require zero paid cloud services or production credentials for local development; keep secrets and `.hydradb/` out of git.

## Issue Tracker & Execution Workflow

Work is tracked as 18 AI-agent-ready GitHub Issues (`#1`–`#18`) on `shaheersystems/riwayah-graph`:

- Labels: `phase:1-infra`..`phase:6-hardening`, `area:{infra,database,ingestion,graph,api,web,docs}`, `priority:{p0,p1,p2}`, `type:{feature,infra,testing}`, `agent-ready`.
- Respect each issue's `Blocked by: #N` edges before starting.
- Follow the issue's **Scope & Target Files**, **Acceptance Criteria**, **Verification Steps**, and **Recommended Skills**.
- Prefer explicit domain logic and tight end-to-end vertical slices over speculative abstractions or many tiny files.

## Disclosed Reference (Read on Demand)

Load only the document that matches the branch of work you are executing:

- [`GLOSSARY.md`](GLOSSARY.md) — Read before naming domain types, database columns, API fields, or UI labels.
- [`docs/architecture.md`](docs/architecture.md) — Read when touching monorepo layout, workspace packages, Docker Compose, root scripts, Python CLI layout, test coverage matrix, phase-to-issue mapping, or v1 Definition of Done.
- [`docs/data-model.md`](docs/data-model.md) — Read when designing, migrating, seeding, or querying PostgreSQL tables (`packages/database`).
- [`docs/graph-model.md`](docs/graph-model.md) — Read before writing HydraDB clients, integer `id` mappings, OpenCypher/GraphBLAS queries, health checks, sync logic, or rebuild flows (`packages/graph`).
- [`docs/ingestion.md`](docs/ingestion.md) — Read when auditing datasets, building Python adapters, normalizing Arabic text, extracting chains, resolving narrator candidates, validating imports, or generating data-quality reports (`ingestion/`).
- [`docs/api-and-ui.md`](docs/api-and-ui.md) — Read when implementing Fastify endpoints, Zod contracts, admin guards, Cytoscape.js Graph Explorer, Hadith/Narrator/Chain/Data Quality pages, or RTL Arabic UI (`packages/contracts`, `apps/api`, `apps/web`, `packages/ui`).

## Agent Skills

48 curated project skills are vendored under `.agents/skills/` (lockfile: `skills-lock.json`), covering Matt Pocock's engineering workflow skills, Cursor `pstack` engineering/principle skills, Vercel React/Next.js/Turborepo skills, Anthropic frontend/webapp-testing skills, shadcn/ui, Supabase Postgres best practices, and wshobson backend/API/Python skills. Read the `SKILL.md` for each skill named in your target issue's `Recommended Skills` section before implementing.


### Note:
Before UI work, read the canvas in taste/linear: its :root values, header rules and the pieces of the kinds the work needs
