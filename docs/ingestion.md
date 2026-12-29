# Data Ingestion & Quality (`ingestion/`)

Python remains a dedicated offline/CLI ingestion and data-processing component (no Python HTTP server).

## Dataset Audit

Audited on 2026-12-29 from the files themselves, not only their READMEs. Exact versions, URLs, sizes, and SHA-256 checksums are in `data/manifests/`. Structural checks say nothing about scholarly accuracy: no dataset here is verified, and none is claimed to be complete.

| | [hadith-json](https://github.com/AhmedBaset/hadith-json) | [Ifta Sunnah](https://github.com/JehadOumer/Ifta-Sunnah-Hadith-and-Narrators-Dataset) | [isnad-chrono](https://huggingface.co/datasets/HeshamHaroon/isnad-chrono) | [Isnad_Database](https://github.com/Salman-Naif/Isnad_Database) |
|---|---|---|---|---|
| **v1 decision** | Text adapter; chains only through experimental extraction | **Structured adapter** | Deferred | Deferred |
| **Version** | commit `70b83d6` | commit `0821540`; Kaggle graph v7, original v14 | v0.1.1, commit `5f78eea` | commit `b349f9b` |
| **Format** | JSON, one file per book | JSON, one file per book (on Kaggle) | Parquet | Application code; no data |
| **Hadiths** | 50,884 in 17 books | 257,840 (graph), 276,347 (original) in 33 books, as published | 90,003 with chains; IDs only | None published |
| **Arabic / English text** | Yes / yes | Yes / no | No / no | No / no |
| **Chapters** | Yes | Original release only | No | No |
| **Narrator IDs** | No | Yes, 20,957 profiles | Yes, 23,487, without names | No |
| **Ordered chains** | No | Yes | Yes, 108,240 | No |
| **Transmission terms** | Only inside the text | Listed per hadith, not tied to a chain step | Yes, per step | No |
| **Licence** | None | CC BY-NC-SA 3.0 IGO (graph), CC BY-SA 4.0 (original) | CC BY 4.0 | MIT, code only |
| **Commit data here?** | No | No | Not needed | Nothing to commit |

Identifiers are not interchangeable between datasets. Never join on a hadith, book, or narrator ID from a different source.

### hadith-json

- Fields: `id`, `idInBook`, `chapterId`, `bookId`, `arabic`, `english.narrator`, `english.text`, plus book metadata and a chapter list. All 17 `by_book` files were checked; `by_chapter` repeats the same data in another layout and was not.
- `id` is unique across all files and every `chapterId` resolves. Chapter IDs are not all integers: `35.2` (83 hadiths in an-Nasa'i) and `8.2` (2 in the Shama'il). `0` is a valid ID.
- Gaps: 125 blank Arabic texts, all in the Muwatta. 3,442 blank English texts, including all 3,406 in ad-Darimi. The README says chapters 8-30 of Musnad Ahmad are missing.
- `english.narrator` usually names only the final authority. It is not a chain.
- The data was scraped from Sunnah.com and has no licence. Requests for one ([20](https://github.com/AhmedBaset/hadith-json/issues/20), [21](https://github.com/AhmedBaset/hadith-json/issues/21), [22](https://github.com/AhmedBaset/hadith-json/issues/22)) are unanswered. Sunnah.com's own terms could not be read because it refused automated access. Use it locally only, and get permission before publishing its text.

### Ifta Sunnah

- The GitHub repository holds scripts and split lists only. The data is in Kaggle releases, and v1 needs two of them, joined on `mainId`: **graph** for chains with narrator IDs, and **original** for chapters and `ifta_narrators.json`.
- One book was inspected in both releases (`al-marasil-li-abi-dawud`), with the full narrator catalogue. The other 32 books were not opened, so corpus-wide counts are the publisher's.
- The graph README does not match its files. It describes 19 fields and a bundled narrator file; the inspected book has 9 fields (no `chapter`), and the release has no narrator file.
- In the sample, all 520 graph hadiths exist in the original with identical text, and all 3,155 chain steps resolve to a narrator profile. The graph release omits 23 of the original's 543 hadiths, because it drops any hadith with an unresolvable step. Chain names differ from the original in 2 of the 520.
- `chain_of_narrators` holds one list per path, each step being `[narrator_id, display_name]`. The compiler is the last step.
- Narrator IDs `0`, `1`, and `2` are placeholders for unidentified people, not individuals. Leave them out of the narrator catalogue and leave their mentions unlinked.
- 153 display names are shared by 322 profiles, so names cannot serve as keys.
- Dates are Hijri free text, such as ranges and "after N". Do not reduce an uncertain date to an exact year.
- `hadith_text_diac` includes edition page markers and editors' footnotes. Keep it verbatim.
- The graph release's licence is non-commercial, and the uploader's right to license the platform's text is unconfirmed. No reuse terms were found on the platform's home or about page.

### isnad-chrono

- The chains are well formed: positions always run from 0 without gaps, and every narrator ID resolves. 111,678 of 702,156 steps have no transmission term, including the last step of all but one chain, where none is expected.
- It deliberately publishes no hadith text or narrator names, and our model requires both. Filling them in would mean collecting them from hdith.com, whose licence is unstated.
- It comes from a partial crawl: 41.3% of its listed hadith occurrences have a parsed chain. Reconsider it later for narrator dating.

### Isnad_Database

- This is a search service, not a dataset. Its texts were converted from Shamela editions that the team says it may not redistribute, and the only record file is a made-up format example.

### Getting the data

Download files from the URLs in `data/manifests/*.json` into `data/raw/` (ignored by git) and compare SHA-256 checksums before importing. The Kaggle files were downloadable without an account at audit time. The full Ifta releases total about 15.4 GB, so start with single books.

## Source Adapter Contract

Implement adapters for datasets consumable in v1. Each adapter must:
- Parse the source format.
- Preserve original text verbatim.
- Preserve source-specific identifiers.
- Extract book and chapter metadata.
- Extract narrator chain data when available.
- Record source attribution and provenance.
- Report missing or malformed data.
- Emit the common Pydantic internal ingestion format (below).

For datasets lacking structured chains, implement a parsing interface and a clearly marked experimental extraction pipeline. Do not fabricate narrator relationships when a chain cannot be reliably extracted, and do not use AI to invent or silently correct chains.

## Common Ingestion Format

An adapter emits an `IngestedDataset` (`ingestion/src/validation/models.py`) covering a whole source or a single book. Dataset-level provenance (name, version, checksum, licence, import time) is stored once, on its `IngestedSource`. Rules the types cannot fully express:

- **Pass defects through.** The models reject adapter mistakes such as wrong types or unknown fields. Faulty source values, such as blank text or a missing ID, must be passed on as supplied so that the validator reports them.
- **Identifiers are strings** spelled as in the source (`"35.2"`, `"0"`).
- **Reverse chains when needed.** Position `0` is the mention nearest the compiler. Ifta and isnad-chrono both store chains in the opposite order.
- **Narrator links are the source's claim.** `source_narrator_id` points into the source's own catalogue. Linking to a canonical narrator happens later, in identity resolution.
- **Chains start unverified.** The format has no way to mark a chain verified.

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

`validate_dataset(dataset)` returns a `ValidationReport` with record counts, issue counts, and every issue's code, severity, source, record ID, location, field, and message. It never changes a record.

- An **error** means the record cannot be imported as it stands. A **warning** marks a gap that can be imported: blank original English text, a hadith whose source gives no chapter, or a source with neither version nor checksum.
- It also reports duplicate book, chapter, narrator, and chain identifiers, and narrators whose birth year is after their death year.
- Hadith identifiers must be unique within a book, matching the database key. When validating book by book, each `IngestedDataset` must contain the whole book for duplicates to be found.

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
