# HydraDB Graph Model (`packages/graph`)

HydraDB ([https://hydradb.com/#Architecture](https://hydradb.com/#Architecture), [`hydra-db/hydradb`](https://github.com/hydra-db/hydradb)) is the **derived, rebuildable** graph database. PostgreSQL is always authoritative.

## Architecture & Runtime

- Object-store-native distributed graph database written in Rust on **SlateDB** (durable WAL, manifests, SSTs, and immutable CSC index generations), with disposable local memory and SSD/NVMe caches.
- Container image: `ghcr.io/hydra-db/hydradb:latest` (use `0.5.0+` to avoid `0.4.x` stack overflow issues).
- Supports snapshot-consistent **OpenCypher** and SuiteSparse **GraphBLAS** path/degree procedures (`algo.SPpaths`, `algo.SSpaths`, `algo.MSpaths`, `algo.degree`).

### Local Docker Configuration & Health Endpoints

- `CLOUD_PROVIDER=local`, `LOCAL_PATH=/data` (persistent volume), `GRAPH_NAMESPACE=default`, `GRAPH_ID=default`, `GRAPH_CELL_ID=cell-0`, `GRAPH_CELLS=cell-0`, `GRAPH_NODE_ID=node-0`.
- Auth: bearer token file mounted read-only at `GRAPH_AUTH_TOKEN_FILE=/run/secrets/auth-token` (passed as the password over Bolt with any non-empty username, or `Authorization: Bearer <token>` over HTTP). Set `GRAPH_ALLOW_PLAINTEXT=true` strictly for local development.
- **Ports and health checks are distinct and NOT interchangeable:**
  - `7687` — Bolt 5.x (Neo4j-compatible Bolt drivers)
  - `8443` — HTTP Query API (`POST /v1/graphs/{graph_id}/query`, `GET /healthz` returning `{"status":"ok"}`)
  - `9090` — Admin (`GET /readyz` returning HTTP **200 with an empty body**, `GET /metrics`)

## Node Types & Relationships

Node labels:
- `Narrator`
- `Hadith`
- `Chain`
- `Book`
- `Chapter`

Directed relationship types:
- `TRANSMITTED_FROM` — convention: a narrator points to the teacher or source from whom they transmitted.
- `HAS_NARRATOR`
- `HAS_CHAIN`
- `BELONGS_TO`
- `NEXT_IN_CHAIN`

Every relationship must retain supporting evidence and chain references (`chain_id`, `evidence_reference`, `verification_status` / `position` where applicable).

## HydraDB Identity, Dialect & Consistency Rules

1. **Deterministic integer `id` + `pg_id`**: Each node must carry a deterministic signed 64-bit integer `id` (HydraDB uses integer `id` as the upsert key and requires fixed integer `id` anchors for variable-length path traversals) alongside `pg_id` (the stable PostgreSQL identifier).
2. **Directed single-type patterns**: Always write strictly directed patterns with a single relationship type (undirected patterns are rejected). Remember inbound variable-length semantics: `(x)<-[:R*1..2]-(c {id: 3})` walks edges *from* `c`, not into `c`; store reverse edges explicitly when needed.
3. **Finite upper bounds**: Always specify a finite maximum on variable-length traversals (`*1..N`); unbounded `*` or `*1..` patterns are rejected.
4. **Subset limitations**: `RETURN *`, `CONTAINS`, `ENDS WITH`, and `MERGE ... ON CREATE` / `ON MATCH` are not supported. Use `=`, `<>`, `<`, `>`, `<=`, `>=`, `STARTS WITH`, `IN`, `IS NULL`, `IS NOT NULL`.
5. **Idempotent writes (avoid duplicate edges)**: Use `MERGE` followed by `MATCH ... SET`, or bare-edge `UNWIND ... CREATE` batches. Do NOT re-run plain `CREATE` with properties, which creates parallel duplicate edges.
6. **Auto-commit semantics**: Individual statements auto-commit (`ROLLBACK` cannot undo committed writes), so design sync batches to be safe, repeatable, and resumable.

## Synchronization & Rebuild Requirements

The synchronization service (`packages/graph/projection/`) must:
- Create or update graph nodes and relationships idempotently.
- Remove stale projections when necessary (e.g. `UNWIND $ids AS id MATCH (n {id: id}) DETACH DELETE n`).
- Rebuild the entire HydraDB graph from PostgreSQL (clearing owned ID ranges or resetting the local HydraDB store directory/cell and replaying PostgreSQL).
- Support targeted re-synchronization after manual narrator identity merges.
- Report synchronization errors explicitly without silently discarding failed updates.
