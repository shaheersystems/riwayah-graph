# PostgreSQL Data Model (`packages/database`)

PostgreSQL is the **sole authoritative store**. Implement the normalized relational schema with Drizzle ORM, versioned migrations, explicit transaction boundaries, foreign keys, unique constraints, and indexes.

## Schema Rules

- **Non-unique narrator names**: Do NOT place a unique constraint on narrator names — distinct historical individuals share identical names.
- **Explicit chain order**: Preserve exact ordering with `chain_narrators.position` (unique per `(chain_id, position)`). Never reconstruct an Isnad via alphabetical ordering or graph traversal.
- **Immutable originals**: Separate original source text and spellings from normalized or extracted fields.
- **Traceable edges**: Derive `transmission_edges` from chain records and retain `chain_id` and `evidence_reference`.
- **Recoverable merges**: When two narrators are merged manually, record a full audit trail and snapshot so affected chains and graph projections remain traceable and recoverable.

## Required Tables

### `data_sources`
`id`, `name`, `source_url`, `version`, `license`, `attribution`, `checksum`, `import_metadata`.

### `books`
`id`, `source_id` (FK), `name`, `arabic_name`, `slug`, `collection_metadata`.

### `chapters`
`id`, `book_id` (FK), `source_chapter_id`, `chapter_number`, `title`, `arabic_title`.

### `hadiths`
`id`, `source_id` (FK), `book_id` (FK), `chapter_id` (nullable FK), `source_hadith_id`, `arabic_text`, `original_english_text`, `source_metadata`, `import_status`.
- Unique constraint on `(source_id, book_id, source_hadith_id)`.

### `translations`
`id`, `hadith_id` (FK), `language`, `translator`, `narrator_text`, `translated_text`, `source_reference`.

### `narrators`
`id`, `canonical_name`, `arabic_name`, `normalized_arabic_name`, `kunya`, `nasab`, `laqab`, `birth_year`, `death_year`, `biography`, `identity_status`.
- Index `normalized_arabic_name`. Keep names non-unique.

### `narrator_aliases`
`id`, `narrator_id` (FK), `alias`, `normalized_alias`, `source`, `alias_type`.
- Index `normalized_alias`.

### `chains`
`id`, `hadith_id` (FK), `source_id` (FK), `original_chain_text`, `extraction_method`, `extraction_confidence`, `verification_status`.

### `chain_narrators`
`id`, `chain_id` (FK), `position`, `narrator_id` (nullable FK), `original_name`, `original_name_arabic`, `transmission_term`, `resolution_status`, `extraction_confidence`.
- Unique constraint on `(chain_id, position)`. Check `position >= 0`.

### `transmission_edges`
`id`, `source_narrator_id` (FK), `target_narrator_id` (FK), `relationship_type`, `chain_id` (FK), `evidence_reference`, `verification_status`.
- Index `(source_narrator_id, target_narrator_id)`.

### `narrator_identity_candidates`
`id`, `mention_reference`, `candidate_narrator_id` (FK), `matching_score`, `matching_reasons`, `review_status`.

### `narrator_merge_audit`
`id`, `source_narrator_id`, `target_narrator_id`, `merged_by`, `reason`, `affected_chain_ids`, `previous_snapshot` (JSONB for recoverability), `created_at`.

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
