"""Validate an ``IngestedDataset`` and report source-data defects without altering any record.

An error means the record cannot be imported as it stands. A warning means it can, with a gap.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Hashable
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field

from validation.models import IngestedChain, IngestedDataset, IngestedHadith

RecordType = Literal[
    "source", "book", "chapter", "narrator", "hadith", "translation", "chain", "chain_narrator"
]


class Severity(StrEnum):
    ERROR = "error"
    WARNING = "warning"


class IssueCode(StrEnum):
    # The seven classes required by docs/ingestion.md.
    MISSING_SOURCE_IDENTIFIER = "missing_source_identifier"
    INVALID_TEXT = "invalid_text"
    DUPLICATE_HADITH_IDENTIFIER = "duplicate_hadith_identifier"
    MISSING_BOOK_OR_CHAPTER_REFERENCE = "missing_book_or_chapter_reference"
    INVALID_CHAIN_POSITION = "invalid_chain_position"
    EMPTY_CHAIN = "empty_chain"
    INVALID_NARRATOR_REFERENCE = "invalid_narrator_reference"
    # Further defects that PostgreSQL would reject or that an upsert would silently overwrite.
    DUPLICATE_RECORD_IDENTIFIER = "duplicate_record_identifier"
    INVALID_LIFE_YEARS = "invalid_life_years"


class ValidationIssue(BaseModel):
    model_config = ConfigDict(frozen=True)

    code: IssueCode
    severity: Severity
    source: str
    record_type: RecordType
    record_id: str
    """Source identifiers from book to record, e.g. ``1/42/0``. ``?`` marks a missing one."""
    location: str
    """Path to the record in the dataset, unique even when its identifiers are missing."""
    field: str
    message: str


class RecordCounts(BaseModel):
    books: int = 0
    chapters: int = 0
    narrators: int = 0
    hadiths: int = 0
    translations: int = 0
    chains: int = 0
    narrator_mentions: int = 0
    hadiths_without_chains: int = 0


class ValidationReport(BaseModel):
    source: str
    source_version: str | None
    source_checksum: str | None
    counts: RecordCounts
    issues: list[ValidationIssue] = Field(default_factory=list)

    @property
    def errors(self) -> list[ValidationIssue]:
        return [issue for issue in self.issues if issue.severity is Severity.ERROR]

    @property
    def warnings(self) -> list[ValidationIssue]:
        return [issue for issue in self.issues if issue.severity is Severity.WARNING]

    @computed_field
    @property
    def error_count(self) -> int:
        return len(self.errors)

    @computed_field
    @property
    def warning_count(self) -> int:
        return len(self.warnings)

    @computed_field
    @property
    def issue_counts(self) -> dict[str, int]:
        return dict(Counter(issue.code.value for issue in self.issues))

    @computed_field
    @property
    def is_valid(self) -> bool:
        return self.error_count == 0


def validate_dataset(dataset: IngestedDataset) -> ValidationReport:
    """Check every record and return all issues found, in dataset order."""
    return _Validator(dataset).run()


def _is_blank(value: str | None) -> bool:
    return value is None or not value.strip()


def _record_id(*parts: str | None) -> str:
    return "/".join("?" if part is None or not part.strip() else part for part in parts)


def _is_arabic_letter(char: str) -> bool:
    # Tatweel only stretches a line, but Unicode classes it as a letter.
    return (
        char.isalpha()
        and char != "\u0640"
        and (
            "\u0600" <= char <= "\u06ff"
            or "\u0750" <= char <= "\u077f"
            or "\u0870" <= char <= "\u08ff"
            or "\ufb50" <= char <= "\ufdff"
            or "\ufe70" <= char <= "\ufefc"
        )
    )


def _is_latin_letter(char: str) -> bool:
    return char.isalpha() and char <= "\u024f"


def _text_defect(text: str, language: str) -> str | None:
    """Describe why non-blank text is unusable, or return None."""
    if "\ufffd" in text:
        return "contains the Unicode replacement character, so source bytes were lost"
    if any(ord(char) < 32 and char not in "\t\n\r" for char in text):
        return "contains control characters"
    if language == "ar" and not any(map(_is_arabic_letter, text)):
        return "contains no Arabic letters"
    if language == "en" and not any(map(_is_latin_letter, text)):
        return "contains no Latin letters"
    return None


class _Validator:
    def __init__(self, dataset: IngestedDataset) -> None:
        self._dataset = dataset
        self._issues: list[ValidationIssue] = []
        self._first_seen: dict[Hashable, str] = {}
        self._book_ids = {book.source_book_id for book in dataset.books}
        self._chapter_keys = {(c.source_book_id, c.source_chapter_id) for c in dataset.chapters}
        self._narrator_ids = {narrator.source_narrator_id for narrator in dataset.narrators}

    def run(self) -> ValidationReport:
        source = self._dataset.source
        if _is_blank(source.version) and _is_blank(source.checksum):
            self._add(
                IssueCode.MISSING_SOURCE_IDENTIFIER,
                ("source", source.name, "source"),
                "version",
                "source has neither a version nor a checksum, so the import is not reproducible",
                Severity.WARNING,
            )
        self._check_books_and_chapters()
        self._check_narrators()
        for index, hadith in enumerate(self._dataset.hadiths):
            self._check_hadith(hadith, f"hadiths[{index}]")

        return ValidationReport(
            source=source.name,
            source_version=source.version,
            source_checksum=source.checksum,
            counts=self._counts(),
            issues=self._issues,
        )

    def _counts(self) -> RecordCounts:
        hadiths = self._dataset.hadiths
        return RecordCounts(
            books=len(self._dataset.books),
            chapters=len(self._dataset.chapters),
            narrators=len(self._dataset.narrators),
            hadiths=len(hadiths),
            translations=sum(len(h.translations) for h in hadiths),
            chains=sum(len(h.chains) for h in hadiths),
            narrator_mentions=sum(len(c.narrators) for h in hadiths for c in h.chains),
            hadiths_without_chains=sum(not h.chains for h in hadiths),
        )

    def _add(
        self,
        code: IssueCode,
        record: tuple[RecordType, str, str],
        field: str,
        message: str,
        severity: Severity = Severity.ERROR,
    ) -> None:
        record_type, record_id, location = record
        self._issues.append(
            ValidationIssue(
                code=code,
                severity=severity,
                source=self._dataset.source.name,
                record_type=record_type,
                record_id=record_id,
                location=location,
                field=field,
                message=message,
            )
        )

    def _check_identifier(
        self,
        record: tuple[RecordType, str, str],
        field: str,
        value: str | None,
        scope: Hashable = None,
        duplicate_code: IssueCode = IssueCode.DUPLICATE_RECORD_IDENTIFIER,
    ) -> None:
        """Require an identifier that is unique for its record type within ``scope``."""
        if _is_blank(value):
            self._add(
                IssueCode.MISSING_SOURCE_IDENTIFIER, record, field, f"{field} is missing or blank"
            )
            return
        record_type, _, location = record
        first = self._first_seen.setdefault((record_type, scope, value), location)
        if first != location:
            self._add(duplicate_code, record, field, f"{field} {value!r} already used by {first}")

    def _check_book_reference(
        self, record: tuple[RecordType, str, str], book_id: str | None
    ) -> bool:
        if not _is_blank(book_id) and book_id in self._book_ids:
            return True
        problem = (
            "is missing or blank" if _is_blank(book_id) else f"{book_id!r} is not a known book"
        )
        self._add(
            IssueCode.MISSING_BOOK_OR_CHAPTER_REFERENCE,
            record,
            "source_book_id",
            f"source_book_id {problem}",
        )
        return False

    def _check_books_and_chapters(self) -> None:
        for index, book in enumerate(self._dataset.books):
            record = ("book", _record_id(book.source_book_id), f"books[{index}]")
            self._check_identifier(record, "source_book_id", book.source_book_id)

        for index, chapter in enumerate(self._dataset.chapters):
            record_id = _record_id(chapter.source_book_id, chapter.source_chapter_id)
            record = ("chapter", record_id, f"chapters[{index}]")
            self._check_identifier(
                record, "source_chapter_id", chapter.source_chapter_id, chapter.source_book_id
            )
            self._check_book_reference(record, chapter.source_book_id)

    def _check_narrators(self) -> None:
        for index, narrator in enumerate(self._dataset.narrators):
            narrator_id = narrator.source_narrator_id
            record = ("narrator", _record_id(narrator_id), f"narrators[{index}]")
            self._check_identifier(record, "source_narrator_id", narrator_id)
            birth, death = narrator.birth_year, narrator.death_year
            if birth is not None and death is not None and birth > death:
                self._add(
                    IssueCode.INVALID_LIFE_YEARS,
                    record,
                    "birth_year",
                    f"birth year {birth} AH is after death year {death} AH",
                )

    def _check_hadith(self, hadith: IngestedHadith, location: str) -> None:
        book_id, hadith_id = hadith.source_book_id, hadith.source_hadith_id
        record = ("hadith", _record_id(book_id, hadith_id), location)
        self._check_identifier(
            record,
            "source_hadith_id",
            hadith_id,
            book_id,
            IssueCode.DUPLICATE_HADITH_IDENTIFIER,
        )
        if self._check_book_reference(record, book_id):
            self._check_chapter_reference(record, hadith)

        self._check_text(record, "arabic_text", hadith.arabic_text, "ar")
        # English is optional, so a blank value is a gap in the source rather than a broken record.
        if hadith.original_english_text is not None:
            self._check_text(
                record,
                "original_english_text",
                hadith.original_english_text,
                "en",
                blank_severity=Severity.WARNING,
            )

        for index, translation in enumerate(hadith.translations):
            self._check_text(
                (
                    "translation",
                    _record_id(book_id, hadith_id, translation.language),
                    f"{location}.translations[{index}]",
                ),
                "translated_text",
                translation.translated_text,
                translation.language,
            )
        for index, chain in enumerate(hadith.chains):
            self._check_chain(hadith, location, chain, f"{location}.chains[{index}]")

    def _check_chapter_reference(
        self, record: tuple[RecordType, str, str], hadith: IngestedHadith
    ) -> None:
        chapter_id = hadith.source_chapter_id
        if chapter_id is None:
            self._add(
                IssueCode.MISSING_BOOK_OR_CHAPTER_REFERENCE,
                record,
                "source_chapter_id",
                "source supplies no chapter for this hadith",
                Severity.WARNING,
            )
        elif _is_blank(chapter_id) or (hadith.source_book_id, chapter_id) not in self._chapter_keys:
            self._add(
                IssueCode.MISSING_BOOK_OR_CHAPTER_REFERENCE,
                record,
                "source_chapter_id",
                f"source_chapter_id {chapter_id!r} is not a chapter of book "
                f"{hadith.source_book_id!r}",
            )

    def _check_text(
        self,
        record: tuple[RecordType, str, str],
        field: str,
        text: str | None,
        language: str,
        blank_severity: Severity = Severity.ERROR,
    ) -> None:
        if text is None or not text.strip():
            message = f"{field} is missing or blank"
            self._add(IssueCode.INVALID_TEXT, record, field, message, blank_severity)
        elif defect := _text_defect(text, language):
            self._add(IssueCode.INVALID_TEXT, record, field, f"{field} {defect}")

    def _check_chain(
        self, hadith: IngestedHadith, hadith_location: str, chain: IngestedChain, location: str
    ) -> None:
        chain_id = _record_id(hadith.source_book_id, hadith.source_hadith_id, chain.source_chain_id)
        record = ("chain", chain_id, location)
        # Scoped by location: hadiths with missing or duplicate identifiers stay distinct.
        self._check_identifier(record, "source_chain_id", chain.source_chain_id, hadith_location)

        if not chain.narrators:
            self._add(IssueCode.EMPTY_CHAIN, record, "narrators", "chain has no narrators")
            return

        self._check_positions(record, chain)
        for index, mention in enumerate(chain.narrators):
            mention_record = (
                "chain_narrator",
                f"{chain_id}/{mention.position}",
                f"{location}.narrators[{index}]",
            )
            if _is_blank(mention.original_name) and _is_blank(mention.original_name_arabic):
                self._add(
                    IssueCode.INVALID_NARRATOR_REFERENCE,
                    mention_record,
                    "original_name",
                    "mention has neither an original_name nor an original_name_arabic",
                )
            narrator_id = mention.source_narrator_id
            if narrator_id is not None and (
                _is_blank(narrator_id) or narrator_id not in self._narrator_ids
            ):
                self._add(
                    IssueCode.INVALID_NARRATOR_REFERENCE,
                    mention_record,
                    "source_narrator_id",
                    f"source_narrator_id {narrator_id!r} is not in the source's narrator records",
                )

    def _check_positions(self, record: tuple[RecordType, str, str], chain: IngestedChain) -> None:
        """Positions must be exactly 0..n-1. List order is irrelevant; position is the authority."""
        counts = Counter(mention.position for mention in chain.narrators)
        problems = [
            f"position {position} is negative" for position in sorted(counts) if position < 0
        ]
        problems += [
            f"position {position} is used {count} times"
            for position, count in sorted(counts.items())
            if count > 1
        ]
        used = sorted(position for position in counts if position >= 0)
        gap = next((i for i, position in enumerate(used) if i != position), None)
        if gap is not None:
            problems.append(f"positions are not contiguous from 0: {gap} is missing")
        for problem in problems:
            self._add(IssueCode.INVALID_CHAIN_POSITION, record, "narrators.position", problem)
