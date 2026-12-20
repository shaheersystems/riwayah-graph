# Data Ingestion & Quality (`ingestion/`)

Python remains a dedicated offline/CLI ingestion and data-processing component (no Python HTTP server).

## Candidate Datasets to Audit

Inspect these datasets before implementing adapters — verify actual schemas, licensing, data quality, source references, and whether structured narrator IDs and ordered chains exist:

1. `https://github.com/AhmedBaset/hadith-json`
2. `https://github.com/Salman-Naif/Isnad_Database`
3. `https://github.com/JehadOumer/Ifta-Sunnah-Hadith-and-Narrators-Dataset`
4. `https://huggingface.co/datasets/HeshamHaroon/isnad-chrono`

Do not assume identical schemas or compatible identifiers across datasets. Check licensing before committing any data; store manifests and documented import instructions instead of large copyrighted raw datasets. Never claim a dataset is complete or verified without evidence.

## Source Adapter Contract

Implement adapters for datasets consumable in v1. Each adapter must:
- Parse the source format.
- Preserve original text verbatim.
- Preserve source-specific identifiers.
- Extract book and chapter metadata.
- Extract narrator chain data when available.
- Record source attribution and provenance.
- Report missing or malformed data.
- Emit the common Pydantic internal ingestion format.

For datasets lacking structured chains, implement a parsing interface and a clearly marked experimental extraction pipeline. Do not fabricate narrator relationships when a chain cannot be reliably extracted, and do not use AI to invent or silently correct chains.

## Arabic Normalization & Narrator Identity Resolution

1. Normalize Arabic spelling strictly for matching — never modify original Hadith text or silently merge identities.
2. Support aliases, `kunya`, `nasab`, and `laqab`.
3. Match exact normalized strings against known aliases/canonicals; keep homonymous matches ambiguous for review.
4. Generate candidate matches for ambiguous mentions and score them using available structured metadata.
5. Do NOT auto-merge based solely on fuzzy string similarity, and do NOT use embeddings as the primary identity-resolution mechanism.
6. Leave uncertain identities explicitly `unresolved` in `narrator_identity_candidates`.
7. Support operator review/merge with a recoverable audit trail and HydraDB re-sync.

## Ingestion Validation Error Classes

Catch and report:
1. Missing source identifiers
2. Invalid Arabic or English text fields
3. Duplicate source Hadith identifiers
4. Missing chapter or book references
5. Invalid chain positions
6. Empty chain records
7. Invalid narrator references

## Data-Quality Report Metrics (11 Required)

1. Total imported Hadiths
2. Total books and chapters
3. Total extracted chains
4. Total narrator mentions
5. Unique canonical narrators
6. Unresolved narrator mentions
7. Chains with missing narrators
8. Duplicate source records
9. Invalid chain ordering
10. Conflicting identity candidates
11. Graph projection synchronization status (HydraDB)

Always label automated extraction clearly as automated extraction, not scholarly verification.
