# Domain Glossary

Canonical terminology for `riwayah-graph` (Isnad Graph Explorer). Use these exact terms across database schemas, Python ingestion models, HydraDB nodes/edges, Zod contracts, API responses, and UI labels.

| Term | Definition |
|---|---|
| **Hadith** | A recorded prophetic report combining its transmission chain (`Isnad`), text (`Matn`), and source metadata (book, chapter, source IDs, translations). |
| **Matn** | The body/text of a Hadith distinct from its narrator transmission chain. Always preserve original Arabic (and English, if supplied) verbatim. |
| **Isnad / Chain** | An ordered transmission chain record (`chains`) attached to a Hadith and a source dataset, independent of derived graph edges. |
| **Chain Narrator (Narrator Mention)** | A single positional entry (`chain_narrators`) within a chain, retaining `position`, original spelling, optional `transmission_term`, `resolution_status`, and nullable link to a canonical narrator. |
| **Canonical Narrator** | A distinct historical transmitter entity (`narrators`). Names are non-unique because different historical individuals share identical names. |
| **Narrator Alias** | An alternative name/label linked to a canonical narrator (`narrator_aliases`), typed as `kunya` (teknonym, e.g. Abu/Umm), `nasab` (patronymic/lineage, e.g. ibn/bint), `laqab` (epithet/title), `ism` (given name), or spelling variant. |
| **Narrator Identity Candidate** | A proposed match (`narrator_identity_candidates`) between a mention reference and a canonical narrator, carrying a deterministic `matching_score`, structured `matching_reasons`, and `review_status`. |
| **Identity Status** | Resolution state on a canonical narrator record (e.g. verified/canonical, provisional, merged/deprecated). |
| **Resolution Status** | Linkage state on a `chain_narrators` mention (`resolved`, `unresolved`, `ambiguous`) indicating whether it safely maps to a unique canonical narrator. |
| **Transmission Term** | The Arabic/English phrase describing how a narrator received a report from the prior authority (e.g. حدثنا, أخبرنا, عن, سمعت). |
| **Transmission Edge** | A directed narrator-to-narrator relationship (`transmission_edges` in PostgreSQL, `TRANSMITTED_FROM` in HydraDB) derived from adjacent ordered `chain_narrators` records and retaining `chain_id` and `evidence_reference`. Direction convention: student points to the teacher/source from whom they transmitted. |
| **Source Provenance** | Immutable attribution tracking each imported Hadith back to its `data_sources` record, source book ID, source Hadith ID, original text, URL/citation, import timestamp, and dataset version/checksum. |
| **Extraction Method** | How a chain was obtained (e.g. structured source field vs `experimental_text_parser` / automated extraction). |
| **Verification Status** | Trust state of a chain or edge (`verified`, `unverified`, `unresolved`). Automated extraction is always labeled unverified automated extraction, distinct from scholarly grading. |
| **Authoritative Store** | PostgreSQL — single source of truth for all imported records, ordered chains, canonical narrators, audit trails, and derived edge provenance. |
| **Derived Graph Projection** | HydraDB — rebuildable graph database synchronized idempotently from PostgreSQL for bounded traversal, expansion, and path queries. |
