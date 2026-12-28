# PostgreSQL Data Model (`packages/database`)

PostgreSQL is the **sole authoritative store**. Implement the normalized relational schema with Drizzle ORM, versioned migrations, explicit transaction boundaries, foreign keys, unique constraints, and indexes.

## Schema Rules

- **Non-unique narrator names**: Do NOT place a unique constraint on narrator names — distinct historical individuals share identical names.
- **Explicit chain order**: Preserve exact ordering with `chain_narrators.position` (unique per `(chain_id, position)`). Never reconstruct an Isnad via alphabetical ordering or graph traversal.
- **Immutable originals**: Separate original source text and spellings from normalized or extracted fields.
- **Traceable edges**: Derive `transmission_edges` from chain records and retain `chain_id` and `evidence_reference`.
- **Recoverable merges**: When two narrators are merged manually, record a full audit trail and snapshot so affected chains and graph projections remain traceable and recoverable.

## Conventions

- **Keys**: every table has a `bigint` identity `id`, which maps directly onto the signed 64-bit integer node ids HydraDB requires. Use the source identifiers below, not `id`, to match records across imports.
- **Timestamps**: every table has `created_at` (the import timestamp for imported records) and all except `narrator_merge_audit` have `updated_at`. Drizzle refreshes `updated_at`; other writers, such as the Python importer, must set it themselves.
- **Status columns** are `text` with CHECK constraints. Allowed values live in `packages/database/src/schema/enums.ts`:
  - `import_status`: `pending`, `imported`, `flagged`
  - `identity_status`: `verified`, `provisional`, `merged`
  - `alias_type`: `kunya`, `nasab`, `laqab`, `ism`, `variant`
  - `verification_status`: `verified`, `unverified` (default), `unresolved`
  - `resolution_status`: `resolved`, `unresolved` (default), `ambiguous`
  - `review_status`: `pending`, `approved`, `rejected`
- **Upsert keys** for idempotent imports:

  | Table | Unique key |
  |---|---|
  | `data_sources` | `(name, version)`, treating a null version as a value |
  | `books` | `(source_id, source_book_id)`; `(source_id, slug)` is also unique |
  | `chapters` | `(book_id, source_chapter_id)` |
  | `hadiths` | `(source_id, book_id, source_hadith_id)` |
  | `translations` | `(hadith_id, language, translator, source_reference)`, treating nulls as values |
  | `narrators` | `(source_id, source_record_id)`, when the source has narrator identifiers |
  | `narrator_aliases` | `(narrator_id, alias, alias_type)` |
  | `chains` | `(hadith_id, source_id, source_chain_id)` |
  | `chain_narrators` | `(chain_id, position)` |
  | `transmission_edges` | `(chain_id, source_narrator_id, target_narrator_id, relationship_type)` |
  | `narrator_identity_candidates` | `(mention_reference, candidate_narrator_id)` |

- **Chain order and edge direction**: position `0` is the mention nearest the compiler, and each following position is the teacher of the one before it. An edge therefore points from the narrator at position `i` (student) to the narrator at `i + 1` (teacher). Never bridge an edge across an unlinked mention.
- **Deletes**: deleting a hadith removes its translations, chains, mentions, and edges. Sources, books, and chapters cannot be deleted while records depend on them, nor can narrators that appear in a chain, edge, or merge audit.

## Schema Changes and Local Use

1. Edit `packages/database/src/schema/`, then run `pnpm --filter @riwayah/database db:generate --name <change>` and commit the generated SQL. Never edit a migration that has been applied elsewhere.
2. `pnpm db:migrate` applies pending migrations. `pnpm db:seed` adds a synthetic `[FIXTURE]` dataset once; bump its version in `src/seed/fixtures.ts` when changing it.
3. Both use `DATABASE_URL` from the environment or root `.env`, falling back to the Docker Compose defaults.
4. Tests need a running PostgreSQL (`docker compose up -d --wait postgres`). They create and drop their own temporary databases.

## Required Tables

### `data_sources`
`id`, `name`, `source_url`, `version`, `license`, `attribution`, `checksum`, `import_metadata`.

### `books`
`id`, `source_id` (FK), `source_book_id`, `name`, `arabic_name`, `slug`, `collection_metadata`.

### `chapters`
`id`, `book_id` (FK), `source_chapter_id`, `chapter_number`, `title`, `arabic_title`.

### `hadiths`
`id`, `source_id` (FK), `book_id` (FK), `chapter_id` (nullable FK), `source_hadith_id`, `arabic_text`, `original_english_text`, `source_metadata`, `import_status`.
- Unique constraint on `(source_id, book_id, source_hadith_id)`.
- Composite foreign keys keep the book in the same source and the chapter in the same book.

### `translations`
`id`, `hadith_id` (FK), `language`, `translator`, `narrator_text`, `translated_text`, `source_reference`.

### `narrators`
`id`, `source_id` (nullable FK), `source_record_id`, `canonical_name`, `arabic_name`, `normalized_arabic_name`, `kunya`, `nasab`, `laqab`, `birth_year`, `death_year`, `biography`, `identity_status`.
- `birth_year` and `death_year` are Hijri (AH); convert Gregorian source values on import.
- Index `normalized_arabic_name`. Keep names non-unique.

### `narrator_aliases`
`id`, `narrator_id` (FK), `alias`, `normalized_alias`, `source`, `alias_type`.
- Index `normalized_alias`.

### `chains`
`id`, `hadith_id` (FK), `source_id` (FK), `source_chain_id`, `original_chain_text`, `extraction_method`, `extraction_confidence`, `verification_status`.

### `chain_narrators`
`id`, `chain_id` (FK), `position`, `narrator_id` (nullable FK), `original_name`, `original_name_arabic`, `transmission_term`, `resolution_status`, `extraction_confidence`.
- Unique constraint on `(chain_id, position)`. Check `position >= 0`.
- `narrator_id` is set exactly when `resolution_status` is `resolved`.
- At least one of `original_name` and `original_name_arabic` is required.

### `transmission_edges`
`id`, `source_narrator_id` (FK), `target_narrator_id` (FK), `relationship_type`, `chain_id` (FK), `evidence_reference`, `verification_status`.
- Index `(source_narrator_id, target_narrator_id)`. The two narrators must differ.

### `narrator_identity_candidates`
`id`, `mention_reference` (FK to `chain_narrators`), `candidate_narrator_id` (FK), `matching_score`, `matching_reasons`, `review_status`.

### `narrator_merge_audit`
`id`, `source_narrator_id` (FK), `target_narrator_id` (FK), `merged_by`, `reason`, `affected_chain_ids`, `previous_snapshot` (JSONB for recoverability), `created_at`.
- Keep the merged narrator row with `identity_status = 'merged'` rather than deleting it.

## Source Provenance Requirements

Every imported Hadith must retain:
- Source dataset
- Source book identifier
- Source Hadith identifier
- Original Arabic text
- Original English text (if available)
- Source URL or citation (if available)
- Import timestamp
- Dataset version or checksum (where practical)
