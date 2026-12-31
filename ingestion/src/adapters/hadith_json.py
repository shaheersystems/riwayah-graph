"""Source adapter for ``hadith-json`` book files (text adapter + optional experimental chains).

Schema audited in ``docs/ingestion.md`` (commit ``70b83d6``):
- Top-level object per book: ``{id, metadata, chapters, hadiths}``.
- ``chapters`` entries have ``{id, bookId, arabic, english}`` where ``id`` may be ``0`` or a
  decimal such as ``35.2`` / ``8.2``.
- ``hadiths`` entries have ``{id, idInBook, chapterId, bookId, arabic, english: {narrator, text}}``.
- ``hadith-json`` has no structured transmission chains; chains are emitted ONLY when experimental
  extraction is explicitly enabled, and are always tagged ``experimental_text_parser`` and
  ``unverified``.
"""

from __future__ import annotations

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
from parsing.chain_extractor import ExperimentalChainExtractor, RegexDelimiterChainExtractor
from validation.models import (
    IngestedBook,
    IngestedChain,
    IngestedChapter,
    IngestedDataset,
    IngestedHadith,
    IngestedSource,
    IngestedTranslation,
)

DEFAULT_SOURCE_URL = "https://github.com/AhmedBaset/hadith-json"
DEFAULT_ATTRIBUTION = "AhmedBaset/hadith-json, scraped from Sunnah.com"


class HadithJsonAdapter(SourceAdapter):
    """Parse a single ``hadith-json`` book JSON file into the common ingestion format."""

    source_name = "hadith-json"

    def __init__(
        self,
        book_path: Path,
        *,
        source_version: str | None = None,
        source_url: str | None = DEFAULT_SOURCE_URL,
        attribution: str | None = DEFAULT_ATTRIBUTION,
        imported_at: datetime | None = None,
        enable_experimental_chains: bool = False,
        chain_extractor: ExperimentalChainExtractor | None = None,
    ) -> None:
        self._book_path = Path(book_path)
        self._source_version = source_version
        self._source_url = source_url
        self._attribution = attribution
        self._imported_at = imported_at
        if chain_extractor is not None:
            self._chain_extractor: ExperimentalChainExtractor | None = chain_extractor
        elif enable_experimental_chains:
            self._chain_extractor = RegexDelimiterChainExtractor()
        else:
            self._chain_extractor = None

    def load(self) -> AdapterResult:
        warnings: list[AdapterWarning] = []
        skipped_records = 0

        checksum = compute_file_sha256(self._book_path)
        raw = read_json_file(self._book_path)

        source = IngestedSource(
            name=self.source_name,
            imported_at=self._imported_at or utc_now(),
            source_url=self._source_url,
            version=self._source_version,
            checksum=checksum,
            license=None,
            attribution=self._attribution,
            import_metadata={
                "book_file": self._book_path.name,
                "experimental_chain_extraction": self._chain_extractor is not None,
            },
        )

        if not isinstance(raw, dict):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_document",
                    location="root",
                    message="expected top-level JSON object for hadith-json book file",
                )
            )
            return AdapterResult(
                dataset=IngestedDataset(source=source),
                warnings=warnings,
                skipped_records=1,
            )

        book = self._parse_book(raw, warnings)
        chapters, skipped_chapters = self._parse_chapters(raw.get("chapters"), book, warnings)
        hadiths, skipped_hadiths = self._parse_hadiths(raw.get("hadiths"), warnings)
        skipped_records += skipped_chapters + skipped_hadiths

        dataset = IngestedDataset(
            source=source,
            books=[book],
            chapters=chapters,
            narrators=[],
            hadiths=hadiths,
        )
        return AdapterResult(
            dataset=dataset,
            warnings=warnings,
            skipped_records=skipped_records,
        )

    def _parse_book(self, raw: dict[str, Any], warnings: list[AdapterWarning]) -> IngestedBook:
        metadata = raw.get("metadata")
        if not isinstance(metadata, dict):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="missing_field",
                    location="metadata",
                    message="metadata object is missing or not a JSON object",
                )
            )
            metadata = {}

        book_id = stringify_source_id(raw.get("id"))
        if book_id is None:
            book_id = stringify_source_id(metadata.get("id"))
        if book_id is None:
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="missing_field",
                    location="book",
                    message="book id is missing or invalid",
                )
            )

        english_meta = metadata.get("english") if isinstance(metadata.get("english"), dict) else {}
        arabic_meta = metadata.get("arabic") if isinstance(metadata.get("arabic"), dict) else {}

        english_title = _optional_str(english_meta.get("title"))
        arabic_title = _optional_str(arabic_meta.get("title"))
        name = _first_non_blank(english_title, arabic_title, self._book_path.stem)
        slug = slugify_ascii(english_title, self._book_path.stem)

        collection_metadata: dict[str, Any] = {}
        for key in ("length",):
            if key in metadata:
                collection_metadata[key] = metadata[key]
        if english_author := _optional_str(english_meta.get("author")):
            collection_metadata["english_author"] = english_author
        if arabic_author := _optional_str(arabic_meta.get("author")):
            collection_metadata["arabic_author"] = arabic_author
        if english_intro := _optional_str(english_meta.get("introduction")):
            collection_metadata["english_introduction"] = english_intro
        if arabic_intro := _optional_str(arabic_meta.get("introduction")):
            collection_metadata["arabic_introduction"] = arabic_intro

        return IngestedBook(
            source_book_id=book_id,
            name=name,
            slug=slug,
            arabic_name=arabic_title,
            collection_metadata=collection_metadata,
        )

    def _parse_chapters(
        self,
        raw_chapters: Any,
        book: IngestedBook,
        warnings: list[AdapterWarning],
    ) -> tuple[list[IngestedChapter], int]:
        if raw_chapters is None:
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="missing_field",
                    location="chapters",
                    message="chapters list is missing",
                )
            )
            return [], 0
        if not isinstance(raw_chapters, list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_field",
                    location="chapters",
                    message="chapters field is not a list",
                )
            )
            return [], 1

        chapters: list[IngestedChapter] = []
        skipped = 0
        for idx, item in enumerate(raw_chapters):
            location = f"chapters[{idx}]"
            if not isinstance(item, dict):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_record",
                        location=location,
                        message="chapter entry is not a JSON object; skipped",
                    )
                )
                skipped += 1
                continue

            chapter_id = stringify_source_id(item.get("id"))
            chapter_book_id = stringify_source_id(item.get("bookId"))
            if chapter_book_id is None:
                chapter_book_id = book.source_book_id
            if chapter_id is None:
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="missing_field",
                        location=location,
                        message="chapter id is missing or invalid",
                    )
                )

            chapters.append(
                IngestedChapter(
                    source_book_id=chapter_book_id,
                    source_chapter_id=chapter_id,
                    chapter_number=chapter_id,
                    title=_optional_str(item.get("english")),
                    arabic_title=_optional_str(item.get("arabic")),
                )
            )
        return chapters, skipped

    def _parse_hadiths(
        self, raw_hadiths: Any, warnings: list[AdapterWarning]
    ) -> tuple[list[IngestedHadith], int]:
        if raw_hadiths is None:
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="missing_field",
                    location="hadiths",
                    message="hadiths list is missing",
                )
            )
            return [], 0
        if not isinstance(raw_hadiths, list):
            warnings.append(
                AdapterWarning(
                    source=self.source_name,
                    code="malformed_field",
                    location="hadiths",
                    message="hadiths field is not a list",
                )
            )
            return [], 1

        hadiths: list[IngestedHadith] = []
        skipped = 0
        for idx, item in enumerate(raw_hadiths):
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
                skipped += 1
                continue

            hadith_id = stringify_source_id(item.get("id"))
            book_id = stringify_source_id(item.get("bookId"))
            chapter_id = stringify_source_id(item.get("chapterId"))
            id_in_book = stringify_source_id(item.get("idInBook"))

            if hadith_id is None:
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="missing_field",
                        location=location,
                        message="hadith id is missing or invalid",
                    )
                )
            if book_id is None:
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="missing_field",
                        location=location,
                        record_id=hadith_id,
                        message="hadith bookId is missing or invalid",
                    )
                )

            raw_arabic = item.get("arabic")
            if raw_arabic is not None and not isinstance(raw_arabic, str):
                warnings.append(
                    AdapterWarning(
                        source=self.source_name,
                        code="malformed_field",
                        location=location,
                        record_id=hadith_id,
                        message="arabic field is not a string",
                    )
                )
                arabic_text: str | None = None
            else:
                arabic_text = raw_arabic

            english_obj = item.get("english")
            english_text: str | None = None
            english_narrator: str | None = None
            if english_obj is not None:
                if isinstance(english_obj, dict):
                    raw_en_text = english_obj.get("text")
                    if raw_en_text is not None and not isinstance(raw_en_text, str):
                        warnings.append(
                            AdapterWarning(
                                source=self.source_name,
                                code="malformed_field",
                                location=location,
                                record_id=hadith_id,
                                message="english.text is not a string",
                            )
                        )
                    else:
                        english_text = raw_en_text

                    raw_en_narrator = english_obj.get("narrator")
                    if isinstance(raw_en_narrator, str):
                        english_narrator = raw_en_narrator
                else:
                    warnings.append(
                        AdapterWarning(
                            source=self.source_name,
                            code="malformed_field",
                            location=location,
                            record_id=hadith_id,
                            message="english field is not a JSON object",
                        )
                    )

            source_metadata: dict[str, Any] = {}
            if id_in_book is not None:
                source_metadata["id_in_book"] = id_in_book
            if english_narrator is not None:
                source_metadata["english_narrator"] = english_narrator

            translations: list[IngestedTranslation] = []
            if english_text and english_text.strip():
                translations.append(
                    IngestedTranslation(
                        language="en",
                        translated_text=english_text,
                        narrator_text=english_narrator if english_narrator else None,
                    )
                )

            chains: list[IngestedChain] = []
            if self._chain_extractor is not None:
                outcome = self._chain_extractor.extract(
                    arabic_text=arabic_text,
                    english_narrator=english_narrator,
                    english_text=english_text,
                    source_chain_id="0",
                )
                chains.extend(outcome.chains)
                source_metadata["experimental_chain_extraction_status"] = outcome.status
                if outcome.status != "extracted":
                    for warning_msg in outcome.warnings:
                        warnings.append(
                            AdapterWarning(
                                source=self.source_name,
                                code=f"experimental_chain_{outcome.status}",
                                location=location,
                                record_id=hadith_id,
                                message=warning_msg,
                            )
                        )

            hadiths.append(
                IngestedHadith(
                    source_book_id=book_id,
                    source_hadith_id=hadith_id,
                    source_chapter_id=chapter_id,
                    arabic_text=arabic_text,
                    original_english_text=english_text,
                    source_metadata=source_metadata,
                    translations=translations,
                    chains=chains,
                )
            )
        return hadiths, skipped


def _optional_str(value: Any) -> str | None:
    return value if isinstance(value, str) else None


def _first_non_blank(*candidates: str | None) -> str:
    for value in candidates:
        if value and value.strip():
            return value
    return "Untitled Book"
