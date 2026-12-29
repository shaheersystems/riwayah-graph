"""Tests for the common ingestion contract. All records are synthetic placeholders."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import ValidationError

from validation import (
    ExtractionMethod,
    IngestedBook,
    IngestedChain,
    IngestedChainNarrator,
    IngestedChapter,
    IngestedDataset,
    IngestedHadith,
    IngestedNarrator,
    IngestedSource,
    IngestedTranslation,
    IssueCode,
    Severity,
    ValidationIssue,
    validate_dataset,
)

ARABIC = "  نَصٌّ تَجْرِيبِيٌّ ـ ليس حديثًا\r\n"


def make_mention(position: int, **overrides: Any) -> IngestedChainNarrator:
    fields = {"original_name_arabic": "راوٍ تجريبي", "source_narrator_id": "n1"} | overrides
    return IngestedChainNarrator(position=position, **fields)


def make_chain(*mentions: IngestedChainNarrator, **overrides: Any) -> IngestedChain:
    fields = {
        "source_chain_id": "0",
        "extraction_method": ExtractionMethod.STRUCTURED_SOURCE_FIELD,
    } | overrides
    return IngestedChain(narrators=list(mentions), **fields)


def make_hadith(**overrides: Any) -> IngestedHadith:
    fields = {
        "source_book_id": "b1",
        "source_hadith_id": "h1",
        "source_chapter_id": "35.2",
        "arabic_text": ARABIC,
        "original_english_text": "Placeholder, not a hadith.",
        "chains": [make_chain(make_mention(0), make_mention(1, source_narrator_id="n2"))],
    } | overrides
    return IngestedHadith(**fields)


def make_dataset(*hadiths: IngestedHadith, **overrides: Any) -> IngestedDataset:
    fields = {
        "source": IngestedSource(
            name="synthetic", version="1", imported_at=datetime(2026, 1, 1, tzinfo=UTC)
        ),
        "books": [IngestedBook(source_book_id="b1", name="Book", slug="book")],
        "chapters": [IngestedChapter(source_book_id="b1", source_chapter_id="35.2")],
        # Homonyms: distinct people may share a name.
        "narrators": [
            IngestedNarrator(source_narrator_id="n1", canonical_name="Shared Name"),
            IngestedNarrator(source_narrator_id="n2", canonical_name="Shared Name"),
        ],
        "hadiths": list(hadiths),
    } | overrides
    return IngestedDataset(**fields)


def only_issue(dataset: IngestedDataset) -> ValidationIssue:
    issues = validate_dataset(dataset).issues
    assert len(issues) == 1, issues
    return issues[0]


def test_valid_dataset_has_no_issues_and_accurate_counts() -> None:
    translation = IngestedTranslation(language="en", translated_text="Placeholder.")
    report = validate_dataset(
        make_dataset(
            make_hadith(translations=[translation]),
            make_hadith(source_hadith_id="h2", original_english_text=None, chains=[]),
        )
    )

    assert report.issues == []
    assert report.is_valid
    assert report.counts.model_dump() == {
        "books": 1,
        "chapters": 1,
        "narrators": 2,
        "hadiths": 2,
        "translations": 1,
        "chains": 1,
        "narrator_mentions": 2,
        "hadiths_without_chains": 1,
    }


def test_original_text_and_provenance_survive_a_json_round_trip() -> None:
    dataset = make_dataset(make_hadith(citation="Vol. 1, p. 2", source_url="https://example.test"))
    restored = IngestedDataset.model_validate_json(dataset.model_dump_json())

    assert restored == dataset
    assert restored.hadiths[0].arabic_text == ARABIC


@pytest.mark.parametrize(
    ("model", "fields"),
    [
        (IngestedChapter, {"source_book_id": "b1", "source_chapter_id": 35.2}),
        (IngestedChainNarrator, {"position": "0"}),
        (IngestedChainNarrator, {"position": True}),
        (IngestedChainNarrator, {"position": 0, "extraction_confidence": 1.1}),
        (IngestedBook, {"source_book_id": "b1", "name": " ", "slug": "book"}),
        (IngestedBook, {"source_book_id": "b1", "name": "Book", "slug": "book", "typo": 1}),
        (IngestedSource, {"name": "synthetic", "imported_at": datetime(2026, 1, 1)}),
    ],
)
def test_models_reject_adapter_bugs(model: type, fields: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        model(**fields)


def test_ingestion_cannot_mark_a_chain_verified() -> None:
    with pytest.raises(ValidationError):
        make_chain(make_mention(0), verification_status="verified")


@pytest.mark.parametrize("blank", [None, "", "  "])
def test_missing_hadith_identifier_is_reported_with_context(blank: str | None) -> None:
    issue = only_issue(make_dataset(make_hadith(source_hadith_id=blank)))

    assert issue.code is IssueCode.MISSING_SOURCE_IDENTIFIER
    assert issue.severity is Severity.ERROR
    assert issue.source == "synthetic"
    assert issue.record_type == "hadith"
    assert issue.record_id == "b1/?"
    assert issue.location == "hadiths[0]"
    assert issue.field == "source_hadith_id"
    assert issue.message


def test_missing_identifiers_are_reported_for_every_record_type() -> None:
    dataset = make_dataset(
        make_hadith(chains=[make_chain(make_mention(0), source_chain_id="")]),
    )
    dataset = dataset.model_copy(
        update={
            "books": [*dataset.books, IngestedBook(source_book_id=None, name="B", slug="b")],
            "chapters": [
                *dataset.chapters,
                IngestedChapter(source_book_id="b1", source_chapter_id=None),
            ],
            "narrators": [
                *dataset.narrators,
                IngestedNarrator(source_narrator_id=None, canonical_name="N"),
            ],
        }
    )
    issues = validate_dataset(dataset).issues

    assert {i.code for i in issues} == {IssueCode.MISSING_SOURCE_IDENTIFIER}
    assert [i.record_type for i in issues] == ["book", "chapter", "narrator", "chain"]


def test_source_without_version_or_checksum_is_a_warning() -> None:
    source = IngestedSource(name="synthetic", imported_at=datetime(2026, 1, 1, tzinfo=UTC))
    report = validate_dataset(make_dataset(source=source))

    assert [i.code for i in report.warnings] == [IssueCode.MISSING_SOURCE_IDENTIFIER]
    assert report.is_valid


@pytest.mark.parametrize(
    ("field", "text", "severity"),
    [
        ("arabic_text", None, Severity.ERROR),
        ("arabic_text", " \n", Severity.ERROR),
        ("arabic_text", "English only", Severity.ERROR),
        ("arabic_text", "١٢٣ ـ", Severity.ERROR),
        ("arabic_text", "نص \ufffd", Severity.ERROR),
        ("arabic_text", "نص \x00", Severity.ERROR),
        ("original_english_text", "", Severity.WARNING),
        ("original_english_text", "نص عربي", Severity.ERROR),
    ],
)
def test_invalid_text_is_reported(field: str, text: str | None, severity: Severity) -> None:
    issue = only_issue(make_dataset(make_hadith(**{field: text})))

    assert (issue.code, issue.field, issue.severity) == (IssueCode.INVALID_TEXT, field, severity)


def test_blank_translation_is_an_error() -> None:
    translation = IngestedTranslation(language="ur", translated_text=" ")
    issue = only_issue(make_dataset(make_hadith(translations=[translation])))

    assert (issue.code, issue.record_type) == (IssueCode.INVALID_TEXT, "translation")
    assert issue.record_id == "b1/h1/ur"


def test_duplicate_hadith_identifier_points_to_the_first_use() -> None:
    issue = only_issue(make_dataset(make_hadith(), make_hadith()))

    assert issue.code is IssueCode.DUPLICATE_HADITH_IDENTIFIER
    assert issue.location == "hadiths[1]"
    assert "hadiths[0]" in issue.message


def test_hadith_identifiers_only_need_to_be_unique_within_a_book() -> None:
    books = [IngestedBook(source_book_id=b, name=b, slug=b) for b in ("b1", "b2")]
    chapters = [IngestedChapter(source_book_id=b, source_chapter_id="35.2") for b in ("b1", "b2")]
    dataset = make_dataset(
        make_hadith(), make_hadith(source_book_id="b2"), books=books, chapters=chapters
    )

    assert validate_dataset(dataset).issues == []


def test_other_duplicate_identifiers_are_reported() -> None:
    chain = make_chain(make_mention(0))
    dataset = make_dataset(make_hadith(chains=[chain, chain]))
    dataset = dataset.model_copy(
        update={
            "books": dataset.books * 2,
            "chapters": dataset.chapters * 2,
            "narrators": [*dataset.narrators, dataset.narrators[0]],
        }
    )
    issues = validate_dataset(dataset).issues

    assert {i.code for i in issues} == {IssueCode.DUPLICATE_RECORD_IDENTIFIER}
    assert [i.record_type for i in issues] == ["book", "chapter", "narrator", "chain"]


@pytest.mark.parametrize(
    ("overrides", "field", "severity"),
    [
        ({"source_book_id": None}, "source_book_id", Severity.ERROR),
        ({"source_book_id": "unknown"}, "source_book_id", Severity.ERROR),
        ({"source_chapter_id": "unknown"}, "source_chapter_id", Severity.ERROR),
        ({"source_chapter_id": ""}, "source_chapter_id", Severity.ERROR),
        ({"source_chapter_id": None}, "source_chapter_id", Severity.WARNING),
    ],
)
def test_missing_book_or_chapter_reference_is_reported(
    overrides: dict[str, Any], field: str, severity: Severity
) -> None:
    issue = only_issue(make_dataset(make_hadith(**overrides)))

    assert issue.code is IssueCode.MISSING_BOOK_OR_CHAPTER_REFERENCE
    assert (issue.field, issue.severity) == (field, severity)


def test_chapter_must_belong_to_a_known_book() -> None:
    chapters = [
        IngestedChapter(source_book_id="b1", source_chapter_id="35.2"),
        IngestedChapter(source_book_id="b9", source_chapter_id="1"),
    ]
    issue = only_issue(make_dataset(chapters=chapters))

    assert issue.code is IssueCode.MISSING_BOOK_OR_CHAPTER_REFERENCE
    assert issue.record_id == "b9/1"


@pytest.mark.parametrize(
    ("positions", "messages"),
    [
        ([-1, 0], ["position -1 is negative"]),
        ([0, 0, 1], ["position 0 is used 2 times"]),
        ([0, 2], ["positions are not contiguous from 0: 1 is missing"]),
        ([1, 2], ["positions are not contiguous from 0: 0 is missing"]),
    ],
)
def test_invalid_chain_positions_are_reported(positions: list[int], messages: list[str]) -> None:
    chain = make_chain(*(make_mention(p) for p in positions))
    issues = validate_dataset(make_dataset(make_hadith(chains=[chain]))).issues

    assert {i.code for i in issues} == {IssueCode.INVALID_CHAIN_POSITION}
    assert [i.message for i in issues] == messages
    assert issues[0].record_id == "b1/h1/0"


def test_position_not_list_order_is_authoritative() -> None:
    chain = make_chain(make_mention(1), make_mention(0))

    assert validate_dataset(make_dataset(make_hadith(chains=[chain]))).issues == []


def test_empty_chain_is_reported_once() -> None:
    issue = only_issue(make_dataset(make_hadith(chains=[make_chain()])))

    assert (issue.code, issue.record_type) == (IssueCode.EMPTY_CHAIN, "chain")


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"source_narrator_id": "unknown"}, "source_narrator_id"),
        ({"source_narrator_id": ""}, "source_narrator_id"),
        ({"original_name_arabic": " "}, "original_name"),
    ],
)
def test_invalid_narrator_reference_is_reported(overrides: dict[str, Any], field: str) -> None:
    chain = make_chain(make_mention(0, **overrides))
    issue = only_issue(make_dataset(make_hadith(chains=[chain])))

    assert (issue.code, issue.field) == (IssueCode.INVALID_NARRATOR_REFERENCE, field)
    assert issue.record_id == "b1/h1/0/0"


def test_unlinked_mention_with_a_name_is_valid() -> None:
    chain = make_chain(make_mention(0, source_narrator_id=None))

    assert validate_dataset(make_dataset(make_hadith(chains=[chain]))).issues == []


def test_birth_after_death_is_reported() -> None:
    narrator = IngestedNarrator(
        source_narrator_id="n1", canonical_name="N", birth_year=90, death_year=70
    )
    issue = only_issue(make_dataset(narrators=[narrator]))

    assert issue.code is IssueCode.INVALID_LIFE_YEARS


def test_report_serializes_totals_by_severity_and_code() -> None:
    report = validate_dataset(
        make_dataset(make_hadith(arabic_text=""), make_hadith(original_english_text=""))
    )
    payload = json.loads(report.model_dump_json())

    assert (payload["error_count"], payload["warning_count"]) == (2, 1)
    assert payload["issue_counts"] == {"invalid_text": 2, "duplicate_hadith_identifier": 1}
    assert payload["is_valid"] is False
    assert payload["issues"][0]["severity"] == "error"
