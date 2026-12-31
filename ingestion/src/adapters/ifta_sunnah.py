"""Source adapter for the Ifta Sunnah Hadith and Narrators Dataset (structured v1 adapter).

Schema audited in ``docs/ingestion.md`` (Kaggle graph release v7 + original release v14):
- Graph book file (JSON array of hadith records):
  ``mainId``, ``book``, ``hadith_num``, ``hadith_text_diac``, ``names``, ``narrators``,
  ``chain_of_narrators``, ``takhreej``, ``shawahed``.
- Optional original book file joined on ``mainId`` adds ``chapter``, ``hadith_text``,
  ``matn_text``, ``matn_text_diac``, ``narration_words``, ``subjects``, ``ghareeb``,
  ``comparisons``, ``features``.
- Optional ``ifta_narrators.json`` provides narrator profiles keyed by ``narrator_id``.

Non-negotiable invariants enforced by this adapter:
- Preserve ``hadith_text_diac`` verbatim (including page markers and edition footnotes).
- Reverse ``chain_of_narrators`` so ``position = 0`` is the compiler (Ifta stores earliest first).
- Exclude placeholder narrator IDs ``0``, ``1``, and ``2`` from the narrator catalogue and leave
  their chain mentions unlinked (``source_narrator_id = None``) while keeping original names.
- Never reduce uncertain Hijri date strings (ranges, "after N", "or") to an exact integer year.
"""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Any

from adapters.base import (
    AdapterResult,
    AdapterWarning,
    SourceAdapter,
    compute_file_sha256,
    read_json_file,
    slugify_ascii,
    stringify_source_id,
    utc_now,
)
from normalization.arabic import normalize_for_matching
from parsing.chain_extractor import StructuredChainExtractor, StructuredNarratorInput
from validation.models import (
    IngestedBook,
    IngestedChain,
    IngestedChapter,
    IngestedDataset,
    IngestedHadith,
    IngestedNarrator,
    IngestedNarratorAlias,
    IngestedSource,
)

DEFAULT_SOURCE_URL = "https://github.com/JehadOumer/Ifta-Sunnah-Hadith-and-Narrators-Dataset"
DEFAULT_ATTRIBUTION = (
    "Ifta' Sunnah Platform (King Abdullah bin Abdul Aziz Program for the Prophetic Sunnah), "
    "structured by Jehad Oumer"
)
DEFAULT_LICENSE = "CC BY-NC-SA 3.0 IGO (graph); CC BY-SA 4.0 (original)"

# Narrator IDs 0, 1, and 2 in Ifta Sunnah are unidentified-person placeholders, not individuals.
PLACEHOLDER_NARRATOR_IDS: frozenset[str] = frozenset({"0", "1", "2"})

_ARABIC_INDIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
_EXACT_HIJRI_YEAR_RE = re.compile(r"^\s*(?P<year>\d{1,4})\s*(?:هـ|ه|هجرية|هجرى|هجري|ah)?\s*$", re.I)


def parse_unambiguous_hijri_year(raw: str | None) -> int | None:
    """Return an integer Hijri year ONLY when ``raw`` denotes one unambiguous exact year.

    Returns ``None`` for ranges, alternatives, approximations, or free text such as
    ``"220 هـ ، وقيل : 221 هـ"`` or ``"بعد 150 هـ"``.
    """
    if raw is None or not raw.strip():
        return None
    normalized_digits = raw.translate(_ARABIC_INDIC_DIGITS)
    match = _EXACT_HIJRI_YEAR_RE.match(normalized_digits)
    if match is None:
        return None
    return int(match.group("year"))


class IftaSunnahAdapter(SourceAdapter):
    """Parse an Ifta Sunnah book file with optional original-release join and narrator catalogue."""

    source_name = "ifta-sunnah"

    def __init__(
        self,
        graph_book_path: Path,
        *,
        original_book_path: Path | None = None,
        narrators_path: Path | None = None,
        manifest_path: Path | None = None,
        book_id: str | None = None,
        book_slug: str | None = None,
        source_version: str | None = None,
        source_url: str | None = DEFAULT_SOURCE_URL,
        attribution: str | None = DEFAULT_ATTRIBUTION,
        license_name: str | None = DEFAULT_LICENSE,
        imported_at: datetime | None = None,
        filter_narrators_to_book: bool = False,
    ) -> None:
        self._graph_book_path = Path(graph_book_path)
        self._original_book_path = Path(original_book_path) if original_book_path else None
        self._narrators_path = Path(narrators_path) if narrators_path else None
        self._manifest_path = Path(manifest_path) if manifest_path else None
        self._book_id = book_id
        self._book_slug = book_slug
        self._source_version = source_version
        self._source_url = source_url
        self._attribution = attribution
        self._license = license_name
        self._imported_at = imported_at
        self._filter_narrators_to_book = filter_narrators_to_book
        self._chain_extractor = StructuredChainExtractor()

    def load(self) -> AdapterResult:
        warnings: list[AdapterWarning] = []
        skipped_records = 0

        graph_checksum = compute_file_sha256(self._graph_book_path)
        import_metadata: dict[str, Any] = {"graph_book_file": self._graph_book_path.name}
        if self._original_book_path is not None:
            import_metadata["original_book_file"] = self._original_book_path.name
            import_metadata["original_book_sha256"] = compute_file_sha256(self._original_book_path)
        if self._narrators_path is not None:
            import_metadata["narrators_file"] = self._narrators_path.name
            import_metadata["narrators_sha256"] = compute_file_sha256(self._narrators_path)

        source = IngestedSource(
            name=self.source_name,
            imported_at=self._imported_at or utc_now(),
            source_url=self._source_url,
            version=self._source_version,
            checksum=graph_checksum,
            license=self._license,
            attribution=self._attribution,
            import_metadata=import_metadata,
        )

        raw_graph = read_json_file(self._graph_book_path)
        if not isinstance(raw_graph, list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_document",
                    location="root",
                    message="expected top-level JSON array for Ifta Sunnah book file",
                )
            )
            return AdapterResult(
                dataset=IngestedDataset(source=source),
                warnings=warnings,
                skipped_records=1,
            )

        original_by_main_id, skipped_orig = self._load_original_index(warnings)
        skipped_records += skipped_orig

        manifest_entry = self._lookup_manifest_entry(warnings)
        book = self._infer_book(raw_graph, manifest_entry)

        chapters_by_title: dict[str, IngestedChapter] = {}
        referenced_narrator_ids: set[str] = set()
        hadiths: list[IngestedHadith] = []

        for idx, item in enumerate(raw_graph):
            location = f"hadiths[{idx}]"
            if not isinstance(item, dict):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_record",
                        location=location,
                        message="hadith entry is not a JSON object; skipped",
                    )
                )
                skipped_records += 1
                continue

            hadith_id = stringify_source_id(item.get("mainId"))
            if hadith_id is None:
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="missing_field",
                        location=location,
                        message="mainId is missing or invalid",
                    )
                )

            original_record = original_by_main_id.get(hadith_id) if hadith_id is not None else None
            if (
                self._original_book_path is not None
                and hadith_id is not None
                and original_record is None
            ):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="unmatched_original_record",
                        location=location,
                        record_id=hadith_id,
                        message=f"mainId {hadith_id!r} not found in original book file",
                    )
                )

            chapter_title = _extract_chapter_title(item, original_record)
            chapter_id: str | None = None
            if chapter_title is not None:
                chapter = chapters_by_title.get(chapter_title)
                if chapter is None:
                    chapter_id = str(len(chapters_by_title) + 1)
                    chapter = IngestedChapter(
                        source_book_id=book.source_book_id,
                        source_chapter_id=chapter_id,
                        chapter_number=chapter_id,
                        arabic_title=chapter_title,
                    )
                    chapters_by_title[chapter_title] = chapter
                else:
                    chapter_id = chapter.source_chapter_id

            arabic_text = _extract_arabic_text(
                item, original_record, self.source_name, location, hadith_id, warnings
            )

            chains = self._parse_chains(
                item.get("chain_of_narrators"),
                location=location,
                hadith_id=hadith_id,
                referenced_narrator_ids=referenced_narrator_ids,
                warnings=warnings,
            )

            source_metadata = _collect_hadith_metadata(item, original_record)
            hadiths.append(
                IngestedHadith(
                    source_book_id=book.source_book_id,
                    source_hadith_id=hadith_id,
                    source_chapter_id=chapter_id,
                    arabic_text=arabic_text,
                    original_english_text=None,
                    source_metadata=source_metadata,
                    chains=chains,
                )
            )

        narrators, skipped_narrators = self._load_narrators(referenced_narrator_ids, warnings)
        skipped_records += skipped_narrators

        dataset = IngestedDataset(
            source=source,
            books=[book],
            chapters=list(chapters_by_title.values()),
            narrators=narrators,
            hadiths=hadiths,
        )
        return AdapterResult(
            dataset=dataset,
            warnings=warnings,
            skipped_records=skipped_records,
        )

    def _load_original_index(
        self, warnings: list[AdapterWarning]
    ) -> tuple[dict[str, dict[str, Any]], int]:
        if self._original_book_path is None:
            return {}, 0

        raw_original = read_json_file(self._original_book_path)
        if not isinstance(raw_original, list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_document",
                    location="original_book",
                    message="expected top-level JSON array for original Ifta book file",
                )
            )
            return {}, 1

        index: dict[str, dict[str, Any]] = {}
        skipped = 0
        for idx, item in enumerate(raw_original):
            if not isinstance(item, dict):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_record",
                        location=f"original_book[{idx}]",
                        message="original book entry is not a JSON object; skipped",
                    )
                )
                skipped += 1
                continue
            main_id = stringify_source_id(item.get("mainId"))
            if main_id is not None and main_id.strip():
                index[main_id] = item
        return index, skipped

    def _lookup_manifest_entry(self, warnings: list[AdapterWarning]) -> dict[str, Any] | None:
        if self._manifest_path is None:
            return None
        raw = read_json_file(self._manifest_path)
        if not isinstance(raw, dict) or not isinstance(raw.get("books"), list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_document",
                    location="manifest",
                    message="manifest does not contain a 'books' list",
                )
            )
            return None
        filename = self._graph_book_path.name
        for entry in raw["books"]:
            if isinstance(entry, dict) and entry.get("file") == filename:
                return entry
        return None

    def _infer_book(
        self, raw_graph: list[Any], manifest_entry: dict[str, Any] | None
    ) -> IngestedBook:
        first_dict = next((item for item in raw_graph if isinstance(item, dict)), {})
        arabic_book_name = _optional_non_blank(first_dict.get("book"))
        if arabic_book_name is None and manifest_entry is not None:
            arabic_book_name = _optional_non_blank(manifest_entry.get("book"))

        manifest_slug = (
            _optional_non_blank(manifest_entry.get("book_en"))
            if manifest_entry is not None
            else None
        )
        slug = slugify_ascii(self._book_slug or manifest_slug, self._graph_book_path.stem)

        inferred_book_id = self._book_id or _infer_book_id_from_takhreej(raw_graph) or slug
        display_name = arabic_book_name or manifest_slug or slug

        collection_metadata: dict[str, Any] = {}
        if manifest_slug is not None:
            collection_metadata["book_en"] = manifest_slug
        if manifest_entry is not None and "count" in manifest_entry:
            collection_metadata["manifest_record_count"] = manifest_entry["count"]

        return IngestedBook(
            source_book_id=inferred_book_id,
            name=display_name,
            slug=slug,
            arabic_name=arabic_book_name,
            collection_metadata=collection_metadata,
        )

    def _parse_chains(
        self,
        raw_chains: Any,
        *,
        location: str,
        hadith_id: str | None,
        referenced_narrator_ids: set[str],
        warnings: list[AdapterWarning],
    ) -> list[IngestedChain]:
        if raw_chains is None:
            return []
        if not isinstance(raw_chains, list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_field",
                    location=f"{location}.chain_of_narrators",
                    record_id=hadith_id,
                    message="chain_of_narrators is not a list",
                )
            )
            return []

        chains: list[IngestedChain] = []
        for chain_idx, raw_path in enumerate(raw_chains):
            chain_loc = f"{location}.chain_of_narrators[{chain_idx}]"
            if not isinstance(raw_path, list):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_record",
                        location=chain_loc,
                        record_id=hadith_id,
                        message="chain path is not a list; skipped",
                    )
                )
                continue

            mentions: list[StructuredNarratorInput] = []
            for step_idx, step in enumerate(raw_path):
                step_loc = f"{chain_loc}[{step_idx}]"
                parsed = self._parse_chain_step(step, step_loc, hadith_id, warnings)
                if parsed is None:
                    continue
                if parsed.source_narrator_id in PLACEHOLDER_NARRATOR_IDS:
                    warnings.append(
                        AdapterWarning(
                            source=self.source_name,
                            code="placeholder_narrator",
                            location=step_loc,
                            record_id=hadith_id,
                            message=(
                                f"placeholder narrator id {parsed.source_narrator_id!r} "
                                "unlinked from narrator catalogue"
                            ),
                        )
                    )
                elif parsed.source_narrator_id is not None:
                    referenced_narrator_ids.add(parsed.source_narrator_id)
                mentions.append(parsed)

            # Ifta stores earliest authority first and compiler last -> reverse to 0=compiler.
            chain = self._chain_extractor.extract(
                mentions,
                source_chain_id=str(chain_idx),
                direction="earliest_first",
                placeholder_narrator_ids=PLACEHOLDER_NARRATOR_IDS,
            )
            chains.append(chain)
        return chains

    def _parse_chain_step(
        self,
        step: Any,
        location: str,
        hadith_id: str | None,
        warnings: list[AdapterWarning],
    ) -> StructuredNarratorInput | None:
        # Graph release format: [narrator_id, display_name]
        if isinstance(step, list) and len(step) >= 2:
            narrator_id = stringify_source_id(step[0])
            name = step[1] if isinstance(step[1], str) else None
            if narrator_id is None:
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_field",
                        location=location,
                        record_id=hadith_id,
                        message="chain step narrator_id is missing or invalid",
                    )
                )
            return StructuredNarratorInput(
                original_name_arabic=name,
                source_narrator_id=narrator_id,
            )

        # Original release format: plain Arabic display name string
        if isinstance(step, str):
            return StructuredNarratorInput(
                original_name_arabic=step,
                source_narrator_id=None,
            )

        warnings.append(
            AdapterWarning(
                source=self.source_name,
                code="malformed_record",
                location=location,
                record_id=hadith_id,
                message="chain step is neither [narrator_id, display_name] nor a string; skipped",
            )
        )
        return None

    def _load_narrators(
        self, referenced_ids: set[str], warnings: list[AdapterWarning]
    ) -> tuple[list[IngestedNarrator], int]:
        if self._narrators_path is None:
            return [], 0

        raw_narrators = read_json_file(self._narrators_path)
        if not isinstance(raw_narrators, list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_document",
                    location="narrators",
                    message="expected top-level JSON array for ifta_narrators.json",
                )
            )
            return [], 1

        narrators: list[IngestedNarrator] = []
        skipped = 0
        for idx, item in enumerate(raw_narrators):
            location = f"narrators[{idx}]"
            if not isinstance(item, dict):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_record",
                        location=location,
                        message="narrator entry is not a JSON object; skipped",
                    )
                )
                skipped += 1
                continue

            narrator_id = stringify_source_id(item.get("narrator_id"))
            if narrator_id in PLACEHOLDER_NARRATOR_IDS:
                continue

            if (
                self._filter_narrators_to_book
                and narrator_id is not None
                and narrator_id not in referenced_ids
            ):
                continue

            display_name = _optional_non_blank(item.get("display_name"))
            full_name = _optional_non_blank(item.get("name"))
            primary_name = display_name or full_name
            if primary_name is None:
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="missing_field",
                        location=location,
                        record_id=narrator_id,
                        message="narrator has neither display_name nor name; skipped",
                    )
                )
                skipped += 1
                continue

            kunya = _optional_non_blank(item.get("kunya"))
            nasab = _optional_non_blank(item.get("lineage"))
            laqab = _optional_non_blank(item.get("nickname"))

            aliases: list[IngestedNarratorAlias] = []
            seen_aliases: set[tuple[str, str]] = set()

            def _add_alias(
                value: str | None,
                alias_type: str,
                *,
                _aliases: list[IngestedNarratorAlias] = aliases,
                _seen: set[tuple[str, str]] = seen_aliases,
            ) -> None:
                if value is None:
                    return
                key = (alias_type, value)
                if key not in _seen:
                    _seen.add(key)
                    _aliases.append(
                        IngestedNarratorAlias(alias=value, alias_type=alias_type)  # type: ignore[arg-type]
                    )

            if full_name is not None and full_name != primary_name:
                _add_alias(full_name, "variant")
            _add_alias(kunya, "kunya")
            _add_alias(nasab, "nasab")
            _add_alias(laqab, "laqab")

            birth_year = parse_unambiguous_hijri_year(_optional_str(item.get("date_of_birth")))
            death_year = parse_unambiguous_hijri_year(_optional_str(item.get("date_of_death")))
            biography = _format_narrator_biography(item)

            narrators.append(
                IngestedNarrator(
                    source_narrator_id=narrator_id,
                    canonical_name=primary_name,
                    arabic_name=primary_name,
                    normalized_arabic_name=normalize_for_matching(primary_name) or None,
                    kunya=kunya,
                    nasab=nasab,
                    laqab=laqab,
                    birth_year=birth_year,
                    death_year=death_year,
                    biography=biography,
                    aliases=aliases,
                )
            )
        return narrators, skipped


def _infer_book_id_from_takhreej(raw_graph: list[Any]) -> str | None:
    """Extract the book's own numeric ``bookId`` from self-referencing ``takhreej`` entries."""
    for item in raw_graph:
        if not isinstance(item, dict):
            continue
        main_id = stringify_source_id(item.get("mainId"))
        takhreej = item.get("takhreej")
        if main_id is None or not isinstance(takhreej, list):
            continue
        for ref in takhreej:
            if not isinstance(ref, dict):
                continue
            if stringify_source_id(ref.get("mainId")) == main_id:
                book_id = stringify_source_id(ref.get("bookId"))
                if book_id is not None:
                    return book_id
    return None


def _extract_chapter_title(
    item: dict[str, Any], original_record: dict[str, Any] | None
) -> str | None:
    chapter = _optional_non_blank(item.get("chapter"))
    if chapter is not None:
        return chapter
    if original_record is not None:
        return _optional_non_blank(original_record.get("chapter"))
    return None


def _extract_arabic_text(
    item: dict[str, Any],
    original_record: dict[str, Any] | None,
    source_name: str,
    location: str,
    hadith_id: str | None,
    warnings: list[AdapterWarning],
) -> str | None:
    for field in ("hadith_text_diac", "hadith_text"):
        if field in item:
            value = item[field]
            if value is None or isinstance(value, str):
                return value
            warnings.append(
                AdapterWarning(
                    source=source_name,
                    code="malformed_field",
                    location=location,
                    record_id=hadith_id,
                    message=f"{field} is not a string",
                )
            )
            return None
    if original_record is not None:
        for field in ("hadith_text_diac", "hadith_text"):
            value = original_record.get(field)
            if isinstance(value, str):
                return value
    return None


def _collect_hadith_metadata(
    item: dict[str, Any], original_record: dict[str, Any] | None
) -> dict[str, Any]:
    metadata: dict[str, Any] = {}
    if hadith_num := stringify_source_id(item.get("hadith_num")):
        metadata["hadith_num"] = hadith_num
    for key in ("book", "names", "takhreej", "shawahed"):
        if key in item and item[key] is not None:
            metadata[key] = item[key]
    if original_record is not None:
        for key in (
            "matn_text",
            "matn_text_diac",
            "narration_words",
            "subjects",
            "ghareeb",
            "comparisons",
        ):
            if key in original_record and original_record[key] is not None:
                metadata[key] = original_record[key]
    return metadata


def _format_narrator_biography(item: dict[str, Any]) -> str | None:
    fields = (
        ("full_name", "name"),
        ("relation", "relation"),
        ("class", "class_of_narrators"),
        ("school", "school_of_thought"),
        ("rank_ibn_hajar", "rank_by_ibn_hajar"),
        ("rank_al_dhahabi", "rank_by_al_dhahabi"),
        ("birth_place", "country_of_birth"),
        ("residence", "country_of_residence"),
        ("travel", "country_of_travel"),
        ("death_place", "country_of_death"),
        ("date_of_birth", "date_of_birth"),
        ("date_of_travel", "date_of_travel"),
        ("date_of_death", "date_of_death"),
    )
    parts: list[str] = []
    for label, key in fields:
        value = _optional_non_blank(item.get(key))
        if value is not None:
            parts.append(f"{label}: {value}")
    return " | ".join(parts) if parts else None


def _optional_str(value: Any) -> str | None:
    return value if isinstance(value, str) else None


def _optional_non_blank(value: Any) -> str | None:
    return value if isinstance(value, str) and value.strip() else None
