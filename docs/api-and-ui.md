# Backend API & Frontend Specification

## Backend REST API (`apps/api`, `packages/contracts`)

Fastify with Zod validation and OpenAPI documentation. Protect administrative endpoints appropriately even in local v1 deployments.

### Hadiths
- `GET /api/hadiths` (pagination; filters: book, chapter, text search)
- `GET /api/hadiths/:id`
- `GET /api/hadiths/:id/chains`

### Narrators
- `GET /api/narrators`
- `GET /api/narrators/:id`
- `GET /api/narrators/:id/teachers`
- `GET /api/narrators/:id/students`
- `GET /api/narrators/:id/hadiths`
- `GET /api/narrators/:id/chains`

### Graph (Bounded — Never Return the Entire Graph)
- `GET /api/graph/narrator/:id`
- `GET /api/graph/chain/:id`
- `GET /api/graph/hadith/:id`
- `GET /api/graph/path`
- `GET /api/graph/expand/:id`

All graph endpoints must support: node limits, relationship limits, depth limits, book filters, verification-status filters, and pagination or bounded expansion.

### Search
- `GET /api/search` — search across Arabic narrator names, Arabic Hadith text, English narrator names, English Hadith text, book titles, and chapter titles.

### Data Management & Identity Review (Protected)
- `GET /api/admin/imports`
- `GET /api/admin/data-quality`
- `POST /api/admin/graph/rebuild`
- Candidate review & manual narrator merge endpoints (recording `narrator_merge_audit` and re-syncing HydraDB).

*(Also expose `/api/chains`, `/api/chains/:id`, `/api/chains/compare`, `/api/sources`, and `/api/books` to support comparison and filter controls.)*

## Frontend Application (`apps/web`, `packages/ui`)

Modern, research-oriented scholarly interface — avoid generic admin dashboard templates. Primary screen is the interactive **Graph Explorer** built with **Cytoscape.js** (not React Flow).

### Main Navigation (5 Items)
- Graph Explorer (`/`)
- Hadith Library (`/hadiths`)
- Narrators (`/narrators`)
- Chains (`/chains`)
- Data Quality (`/data-quality`)

### Graph Explorer
- Search narrator by Arabic or English name; search Hadith by text or identifier.
- Click narrator to expand teachers and students; limit node expansion.
- Click Hadith to show its chain.
- Click a relationship to inspect supporting chain evidence.
- Filter by collection/book and by verified, unverified, or unresolved status.
- Expand and collapse subgraphs; highlight a selected transmission path.
- Fit graph to viewport, zoom and pan, reset exploration.
- Display narrator details in a side panel.

### Narrator Details
Arabic name, canonical name, known aliases, available biographical metadata, teachers, students, associated Hadiths, associated chains, source references, identity-resolution status.

### Hadith Details
Arabic text, English translation, book and chapter, source identifier, extracted chains, narrator sequence (strict order), extraction confidence, verification status, link to graph visualization.

### Chain Comparison
Select 2 or more chains and visually compare: shared narrators, different transmitters, divergent paths, original ordering, source collection, resolution or verification status.

### UX Requirements
- Responsive design, dark and light themes.
- Proper Arabic RTL rendering and readable Arabic typography.
- Accessible controls and loading, error, and empty states.
- Zero placeholder buttons, fake statistics, or hardcoded mock data presented as real scholarly content.
