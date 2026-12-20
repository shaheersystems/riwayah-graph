# Build Isnad Graph Explorer v1 — A Hadith Narrator Knowledge Graph

You are a senior software architect and full-stack engineer. Your task is to initialize and implement the first working version of an Isnad Graph Explorer: a platform for exploring Hadith transmission chains, visualizing narrator relationships, querying the network, comparing chains, and eventually supporting scholarly research.

This is a real application, not a demo or a collection of mock screens.

Implement everything in a single repository. All frontend applications, backend services, ingestion scripts, database schemas, graph synchronization logic, Docker configuration, documentation, and development tooling must live inside this repo.

Prioritize correctness, data provenance, maintainability, and a working end-to-end vertical slice over excessive abstraction.

---

## 1. Project objectives

The first version must support:

1. Importing structured Hadith datasets.
2. Preserving original Hadith text and source metadata.
3. Extracting narrator chains from available source data.
4. Representing ordered transmission chains independently of graph edges.
5. Maintaining canonical narrator identities and unresolved identity candidates.
6. Projecting verified or explicitly unverified chain relationships into HydraDB.
7. Searching Hadiths, narrators, books, and chains.
8. Visualizing a narrator transmission network interactively.
9. Exploring individual narrators, teachers, students, and transmission paths.
10. Comparing multiple chains for the same Hadith.
11. Providing data validation, import statistics, and provenance.
12. Running the entire stack locally with one Docker Compose command.

Do not attempt to implement a complete scholarly Hadith grading system in v1. Build the data model and infrastructure that will support one later.

---

## 2. Technology stack

Use the following stack unless you discover a compelling compatibility issue.

### Frontend

- Next.js with App Router
- React
- TypeScript in strict mode
- Tailwind CSS
- shadcn/ui
- Lucide icons
- Cytoscape.js for graph visualization
- TanStack Query for server state
- Zod for runtime validation

Use Cytoscape.js rather than React Flow as the primary graph renderer. This application requires directed network traversal, larger graph layouts, filtering, node expansion, and path visualization.

### Backend

- Node.js
- TypeScript
- Fastify
- Zod for request and response validation
- PostgreSQL as the primary relational database
- HydraDB (https://hydradb.com/#Architecture) as the graph projection (OpenCypher via Bolt 5.x or HTTP Query API)
- Drizzle ORM for PostgreSQL schemas and migrations
- OpenAPI documentation for backend endpoints

The backend must be the sole authority for application data access and graph synchronization.

### Data ingestion

- Python 3
- Pydantic for ingestion data validation
- Pandas only where tabular processing is useful
- Arabic text normalization utilities
- Structured parsing and identity-resolution pipeline
- CLI-based import and validation commands

Python must remain a dedicated ingestion and data-processing component. Do not introduce an unnecessary Python HTTP server.

### Infrastructure

- Docker
- Docker Compose
- PostgreSQL
- HydraDB (object-store-native Rust graph database via `ghcr.io/hydra-db/hydradb`, configured with local object storage for local development)
- Redis only if a concrete v1 requirement justifies it; otherwise omit
- pnpm workspaces
- Turborepo or a simple pnpm workspace if the former adds unnecessary complexity

Everything must run locally without requiring paid external services.

---

## 3. Repository structure

Initialize a clean monorepo similar to:

isnad-graph/
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── styles/
│   │
│   └── api/
│       ├── src/
│       │   ├── modules/
│       │   │   ├── hadiths/
│       │   │   ├── narrators/
│       │   │   ├── chains/
│       │   │   ├── graph/
│       │   │   ├── search/
│       │   │   └── sources/
│       │   ├── plugins/
│       │   ├── lib/
│       │   └── server.ts
│       └── tests/
│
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
│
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
│
├── data/
│   ├── raw/
│   ├── processed/
│   ├── fixtures/
│   └── manifests/
│
├── infra/
│   ├── docker/
│   └── scripts/
│
├── docs/
│   ├── architecture.md
│   ├── data-model.md
│   ├── ingestion.md
│   ├── graph-model.md
│   ├── api.md
│   └── data-quality.md
│
├── docker-compose.yml
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
├── .env.example
├── .gitignore
├── README.md
└── AGENTS.md

Adjust this structure if necessary, but keep clear boundaries between the frontend, API, relational data model, graph projection, and ingestion pipeline.

Do not create dozens of tiny files or abstractions for their own sake.

---

## 4. Data sources and ingestion

Investigate these datasets before implementing the ingestion pipeline:

- https://github.com/AhmedBaset/hadith-json
- https://github.com/Salman-Naif/Isnad_Database
- https://github.com/JehadOumer/Ifta-Sunnah-Hadith-and-Narrators-Dataset
- https://huggingface.co/datasets/HeshamHaroon/isnad-chrono

Inspect their actual structure, schemas, data quality, licensing, source references, and whether they provide structured narrator IDs and ordered chains.

Do not assume that the datasets have identical schemas or compatible identifiers.

### Implement source adapters

Build adapters for the datasets that can actually be consumed in v1.

Each adapter must:

- Parse the source format.
- Preserve original text.
- Preserve source-specific identifiers.
- Extract book and chapter metadata.
- Extract narrator chain data when available.
- Record source attribution.
- Report missing or malformed data.
- Produce a common internal ingestion format.

For datasets without structured chains, implement a parsing interface and a clearly marked experimental extraction pipeline.

Do not fabricate narrator relationships when a chain cannot be reliably extracted.

### Source provenance

Every imported Hadith must retain:

- Source dataset.
- Source book identifier.
- Source Hadith identifier.
- Original Arabic text.
- Original English text, if available.
- Source URL or citation, if available.
- Import timestamp.
- Dataset version or checksum where practical.

The application must distinguish original source text from normalized or extracted data.

---

## 5. PostgreSQL schema

Design a normalized relational schema using Drizzle ORM.

At minimum, implement:

### books

- id
- source_id
- name
- arabic_name
- slug
- collection metadata

### chapters

- id
- book_id
- source_chapter_id
- chapter_number
- title
- arabic_title

### hadiths

- id
- source_id
- book_id
- chapter_id
- source_hadith_id
- arabic_text
- original_english_text
- source_metadata
- import_status

### translations

- id
- hadith_id
- language
- translator
- narrator_text
- translated_text
- source_reference

### narrators

- id
- canonical_name
- arabic_name
- normalized_arabic_name
- kunya
- nasab
- laqab
- birth_year
- death_year
- biography
- identity_status

### narrator_aliases

- id
- narrator_id
- alias
- normalized_alias
- source
- alias_type

### chains

- id
- hadith_id
- source_id
- original_chain_text
- extraction_method
- extraction_confidence
- verification_status

### chain_narrators

- id
- chain_id
- position
- narrator_id
- original_name
- original_name_arabic
- transmission_term
- resolution_status
- extraction_confidence

Preserve the exact chain order. Do not rely on alphabetical ordering or graph traversal to reconstruct the original Isnad.

### transmission_edges

- id
- source_narrator_id
- target_narrator_id
- relationship_type
- chain_id
- evidence_reference
- verification_status

These relationships must be derived from chain records and must retain the chain or source that supports them.

### narrator_identity_candidates

- id
- mention_reference
- candidate_narrator_id
- matching_score
- matching_reasons
- review_status

### data_sources

- id
- name
- source_url
- version
- license
- attribution
- checksum
- import_metadata

Use appropriate unique constraints, indexes, foreign keys, and transaction boundaries.

Do not create an artificial uniqueness constraint on narrator names. Two different historical individuals may share a name.

---

## 6. Narrator identity resolution

Implement a practical first-version identity-resolution system.

The system must:

1. Normalize Arabic spelling for matching purposes.
2. Preserve the original spelling permanently.
3. Support aliases, kunya, nasab, and laqab.
4. Identify exact matches against known aliases.
5. Generate candidate matches for ambiguous mentions.
6. Score candidates using available metadata.
7. Keep uncertain identities unresolved.
8. Provide an interface to review and merge narrator identities.
9. Maintain an audit trail for manual identity changes.

Arabic normalization must never modify the original Hadith text or silently merge identities.

Avoid automatic merging based solely on fuzzy string similarity.

If two narrators are merged, all affected chains and graph projections must remain traceable and recoverable.

---

## 7. HydraDB graph model

Use HydraDB ([https://hydradb.com/#Architecture](https://hydradb.com/#Architecture), [`hydra-db/hydradb`](https://github.com/hydra-db/hydradb)) as a derived graph database.

HydraDB is an object-store-native distributed graph database built in Rust on SlateDB (durable WAL, manifests, SSTs, and immutable CSC index generations) with disposable local memory and SSD/NVMe caches. It supports snapshot-consistent OpenCypher queries, SuiteSparse GraphBLAS path and degree procedures (`algo.SPpaths`, `algo.SSpaths`, `algo.MSpaths`, `algo.degree`), Bolt 5.x (`:7687`), an HTTP Query API (`:8443`, `/healthz`), and an Admin interface (`:9090`, `/readyz`, `/metrics`).

Implement these node types:

- Narrator
- Hadith
- Chain
- Book
- Chapter

Implement relationships:

- TRANSMITTED_FROM
- HAS_NARRATOR
- HAS_CHAIN
- BELONGS_TO
- NEXT_IN_CHAIN

### HydraDB identity, dialect, and consistency rules

- **Deterministic node identity**: Each graph node must carry a deterministic signed 64-bit integer `id` (HydraDB uses integer `id` as the upsert key and requires fixed integer `id` anchors for variable-length path traversals) alongside a stable PostgreSQL identifier property (`pg_id`) for traceability back to PostgreSQL.
- **Directed single-type relationships**: All relationships must be strictly directed with a single relationship type (undirected patterns are rejected). Relationships must retain evidence and chain references. Document the transmission direction clearly, for example: a narrator points to the teacher or source from whom they transmitted (`TRANSMITTED_FROM`). Because inbound variable-length traversals originate from the right-hand node, model or store reverse traversal edges explicitly when needed.
- **Bounded variable-length traversals**: Variable-length path patterns must always specify a finite upper bound (e.g. `*1..6`); unbounded `*` or `*1..` patterns are rejected by HydraDB.
- **Idempotent writes (avoid duplicate edges)**: Use `MERGE` followed by `MATCH ... SET` (HydraDB `MERGE` does not support `ON CREATE` / `ON MATCH`) or bare-edge `UNWIND ... CREATE` batches rather than repeated plain `CREATE` statements (which create parallel duplicate edges).
- **Auto-commit semantics**: Statements auto-commit individually (`ROLLBACK` cannot undo committed writes), so design synchronization batches and error handling to be safe, repeatable, and resumable.

Build an idempotent graph synchronization service that:

- Creates or updates graph nodes.
- Creates or updates relationships.
- Removes stale projections when necessary (e.g. deleting owned ID ranges via `UNWIND ... MATCH ... DETACH DELETE`).
- Can rebuild the graph from PostgreSQL (either by clearing owned ID ranges or resetting the local HydraDB store directory/cell and replaying all PostgreSQL records).
- Supports synchronization after manual identity resolution.
- Reports synchronization errors.
- Does not silently discard failed updates.

PostgreSQL is authoritative. HydraDB must be rebuildable.

---

## 8. Backend API

Implement a REST API with OpenAPI documentation.

Required endpoints:

### Hadiths

GET /api/hadiths
GET /api/hadiths/:id
GET /api/hadiths/:id/chains

Support pagination and filters by book, chapter, and text search.

### Narrators

GET /api/narrators
GET /api/narrators/:id
GET /api/narrators/:id/teachers
GET /api/narrators/:id/students
GET /api/narrators/:id/hadiths
GET /api/narrators/:id/chains

### Graph

GET /api/graph/narrator/:id
GET /api/graph/chain/:id
GET /api/graph/hadith/:id
GET /api/graph/path
GET /api/graph/expand/:id

Graph responses must support:

- Node limits.
- Relationship limits.
- Depth limits.
- Book filters.
- Verification-status filters.
- Pagination or bounded expansion where necessary.

Do not return the entire graph to the browser.

### Search

GET /api/search

Search across:

- Arabic narrator names.
- Arabic Hadith text.
- English narrator names.
- English Hadith text.
- Book titles.
- Chapter titles.

### Data management

GET /api/admin/imports
GET /api/admin/data-quality
POST /api/admin/graph/rebuild

Protect administrative endpoints appropriately, even if the first version is primarily local.

---

## 9. Frontend application

Build a modern, research-oriented interface.

Avoid a generic admin dashboard template.

The primary screen should be an interactive graph explorer.

### Main navigation

- Graph Explorer
- Hadith Library
- Narrators
- Chains
- Data Quality

### Graph Explorer

Implement:

- Search narrator by Arabic or English name.
- Search Hadith by text or identifier.
- Click narrator to expand teachers and students.
- Click Hadith to show its chain.
- Click a relationship to inspect supporting chain evidence.
- Filter by collection and book.
- Filter by verified, unverified, or unresolved data.
- Expand and collapse subgraphs.
- Highlight a selected transmission path.
- Fit graph to viewport.
- Zoom and pan.
- Reset exploration.
- Limit node expansion.
- Display narrator details in a side panel.

### Narrator details

Display:

- Arabic name.
- Canonical name.
- Known aliases.
- Available biographical metadata.
- Teachers.
- Students.
- Associated Hadiths.
- Associated chains.
- Source references.
- Identity-resolution status.

### Hadith details

Display:

- Arabic text.
- English translation.
- Book and chapter.
- Source identifier.
- Extracted chains.
- Narrator sequence.
- Extraction confidence.
- Verification status.
- Link to graph visualization.

### Chain comparison

Allow selecting two or more chains and visually comparing:

- Shared narrators.
- Different transmitters.
- Divergent paths.
- Original ordering.
- Source collection.
- Resolution or verification status.

### UX requirements

- Responsive design.
- Dark and light themes.
- Proper Arabic RTL rendering.
- Readable Arabic typography.
- Accessible controls.
- Loading, error, and empty states.
- No placeholder buttons.
- No fake statistics.
- No hardcoded mock data presented as real scholarly content.

---

## 10. Data quality and validation

Build a data-quality report with:

- Total imported Hadiths.
- Total books and chapters.
- Total extracted chains.
- Total narrator mentions.
- Unique canonical narrators.
- Unresolved narrator mentions.
- Chains with missing narrators.
- Duplicate source records.
- Invalid chain ordering.
- Conflicting identity candidates.
- Graph projection synchronization status.

Implement ingestion validation that catches:

- Missing source identifiers.
- Invalid Arabic or English text fields.
- Duplicate source Hadith identifiers.
- Missing chapter or book references.
- Invalid chain positions.
- Empty chain records.
- Invalid narrator references.

Clearly label automated extraction as automated extraction, not scholarly verification.

---

## 11. Docker and local development

Provide a complete Docker Compose setup.

Services:

- web
- api
- postgres
- hydradb

For the local `hydradb` service, use `ghcr.io/hydra-db/hydradb:latest` with `CLOUD_PROVIDER=local`, `LOCAL_PATH=/data`, a persistent volume, a local development bearer token file (`GRAPH_AUTH_TOKEN_FILE`, with `GRAPH_ALLOW_PLAINTEXT=true` strictly for local development), and ports `7687` (Bolt 5.x), `8443` (HTTP Query API and `/healthz`), and `9090` (Admin `/readyz` and `/metrics` — note `/readyz` returns HTTP 200 with an empty body).

The ingestion CLI may run through a dedicated container or through documented local Python commands.

Requirements:

- Health checks.
- Persistent database volumes.
- Environment variable configuration.
- Startup dependency handling.
- Database migrations.
- Seed and fixture data.
- Graph synchronization.
- Reasonable local development defaults.

Provide:

docker compose up --build

as the primary way to start the application.

The application must not require production credentials or cloud services to run.

Do not commit secrets.

---

## 12. Developer experience

Provide root scripts such as:

- pnpm dev
- pnpm build
- pnpm lint
- pnpm typecheck
- pnpm test
- pnpm db:migrate
- pnpm db:seed
- pnpm graph:sync
- pnpm graph:rebuild

Provide Python CLI commands for:

- Importing datasets.
- Validating source data.
- Extracting chains.
- Resolving narrator candidates.
- Generating ingestion reports.

Document the actual commands and their required arguments.

Set up automated tests for:

- Source adapter parsing.
- Arabic normalization.
- Chain ordering.
- Identity resolution.
- PostgreSQL constraints.
- Graph projection.
- API responses.
- Graph expansion limits.
- Chain comparison.

---

## 13. Implementation phases

Work in the following sequence.

### Phase 1: Repository and infrastructure

- Initialize monorepo.
- Configure TypeScript, Python, linting, and testing.
- Create Docker Compose.
- Configure PostgreSQL and HydraDB.
- Implement migrations.
- Verify that all services start.

### Phase 2: Data ingestion

- Inspect source datasets.
- Implement source adapters.
- Import a manageable but real dataset.
- Preserve source provenance.
- Build the chain extraction pipeline.
- Generate an initial data-quality report.

### Phase 3: Graph projection

- Implement narrator and chain graph models.
- Synchronize PostgreSQL records to HydraDB.
- Implement graph traversal queries.
- Verify chain order and transmission direction.
- Test rebuilding the graph from scratch.

### Phase 4: Backend

- Implement Hadith, narrator, chain, graph, and search endpoints.
- Add validation and OpenAPI.
- Implement bounded graph queries.

### Phase 5: Frontend

- Build the graph explorer.
- Build narrator and Hadith details.
- Implement graph expansion.
- Implement chain comparison.
- Add filters and search.
- Integrate all frontend functionality with the real backend.

### Phase 6: Hardening

- Run automated tests.
- Verify complete Docker startup.
- Verify data import and graph synchronization.
- Check RTL and Arabic rendering.
- Fix integration issues.
- Document limitations and data quality.

Do not stop after generating scaffolding or a design mockup.

---

## 14. Engineering constraints

- Keep the implementation simple and production-oriented.
- Prefer explicit domain logic over excessive generic abstractions.
- Do not introduce microservices beyond the frontend, API, and ingestion worker/CLI boundaries.
- Do not introduce authentication unless it is needed for a real administrative or data-management capability in v1.
- Do not use AI to invent or silently correct Hadith chains.
- Do not use embeddings as the primary narrator identity resolution mechanism.
- Do not infer Hadith authenticity from graph connectivity.
- Preserve original source text and identifiers.
- Keep all relationships traceable to source records.
- Make graph synchronization idempotent.
- Make data import repeatable.
- Do not rely on external APIs for core application functionality.
- Do not commit large copyrighted datasets blindly. Check licensing and provide documented import instructions when necessary.
- Never claim a dataset is complete or verified without evidence.

## 15. Definition of done

The first version is complete when:

1. A developer can clone the repository.
2. Run Docker Compose.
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

## Final instruction

First inspect the repository and available data sources. Then write a short implementation plan and proceed directly to implementation.

Do not stop at the plan and wait for approval.

Make reasonable engineering decisions independently, document important tradeoffs, and ensure the final result is a fully integrated working application.

At the end, provide:

- Implemented features.
- Repository structure.
- Commands to run the application.
- Dataset import instructions.
- Database migration instructions.
- Test results.
- Known limitations.
- Any remaining work required to reach a reliable research-grade narrator graph.

The priority is a working, source-traceable Isnad Graph Explorer, not a superficial prototype.
