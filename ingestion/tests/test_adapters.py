"""Tests for v1 source dataset adapters against representative schema fixtures."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from adapters import (
    HadithJsonAdapter,
    IftaSunnahAdapter,
    parse_unambiguous_hijri_year,
)
from validation import ExtractionMethod, IssueCode, Severity, validate_dataset

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "data" / "fixtures"
FIXED_TIME = datetime(2026, 12, 31, 12, 0, tzinfo=UTC)


def test_hadith_json_adapter_preserves_verbatim_text_and_decimal_chapter_ids() -> None:
    fixture = FIXTURES_DIR / "hadith_json_sample.json"
    adapter = HadithJsonAdapter(
        fixture,
        source_version="70b83d6",
        imported_at=FIXED_TIME,
    )

    result = adapter.load()
    dataset = result.dataset

    assert result.skipped_records == 0
    assert dataset.source.name == "hadith-json"
    assert dataset.source.version == "70b83d6"
    assert dataset.source.checksum is not None and len(dataset.source.checksum) == 64
    assert dataset.source.imported_at == FIXED_TIME

    assert len(dataset.books) == 1
    assert dataset.books[0].source_book_id == "3"
    assert dataset.books[0].arabic_name == "كتاب تجريبي مطابق لهيكل hadith-json"

    assert [c.source_chapter_id for c in dataset.chapters] == ["0", "35.2"]
    assert len(dataset.hadiths) == 4
    assert [h.source_hadith_id for h in dataset.hadiths] == ["1001", "1002", "1003", "1004"]
    assert [h.source_chapter_id for h in dataset.hadiths] == ["0", "35.2", "35.2", "35.2"]

    # Original Arabic text (including Persian yeh/kaf) is untouched.
    assert "لَیْسَ الْخَبَرُ کَالْمُعَایَنَةِ" in (dataset.hadiths[1].arabic_text or "")
    # No chains emitted when experimental extraction is disabled.
    assert all(h.chains == [] for h in dataset.hadiths)
    # Blank English text is passed through verbatim without creating a broken translation.
    assert dataset.hadiths[2].original_english_text == ""
    assert dataset.hadiths[2].translations == []

    # Validator passes with only the expected warning for blank original_english_text.
    report = validate_dataset(dataset)
    assert report.is_valid
    assert len(report.warnings) == 1
    assert report.warnings[0].code is IssueCode.INVALID_TEXT
    assert report.warnings[0].field == "original_english_text"


def test_hadith_json_experimental_extraction_tags_unverified_and_avoids_fabrication() -> None:
    fixture = FIXTURES_DIR / "hadith_json_sample.json"
    adapter = HadithJsonAdapter(
        fixture,
        source_version="70b83d6",
        imported_at=FIXED_TIME,
        enable_experimental_chains=True,
    )

    result = adapter.load()
    hadiths = {h.source_hadith_id: h for h in result.dataset.hadiths}

    # Hadith 1001: parseable Arabic chain -> tagged experimental & unverified, ordered 0..3.
    h1 = hadiths["1001"]
    assert len(h1.chains) == 1
    c1 = h1.chains[0]
    assert c1.extraction_method is ExtractionMethod.EXPERIMENTAL_TEXT_PARSER
    assert c1.verification_status == "unverified"
    assert [n.position for n in c1.narrators] == [0, 1, 2, 3]
    assert [n.original_name_arabic for n in c1.narrators] == [
        "عَبْدُ اللَّهِ بْنُ يُوسُفَ",
        "مَالِكٌ",
        "ابْنِ شِهَابٍ",
        "عُرْوَةَ",
    ]

    # Hadith 1002: single English narrator and no Arabic chain -> NOT fabricated.
    assert hadiths["1002"].chains == []
    # Hadith 1003: tahwil (ح) multi-path marker -> flagged ambiguous, NOT fabricated.
    assert hadiths["1003"].chains == []
    # Hadith 1004: explicit multi-step English narrator string -> experimental English chain.
    h4 = hadiths["1004"]
    assert len(h4.chains) == 1
    assert h4.chains[0].extraction_method is ExtractionMethod.EXPERIMENTAL_TEXT_PARSER
    assert [n.original_name for n in h4.chains[0].narrators] == ["Malik", "Nafi", "Ibn Umar"]

    warning_codes = {w.code for w in result.warnings}
    assert "experimental_chain_empty" in warning_codes
    assert "experimental_chain_ambiguous" in warning_codes

    report = validate_dataset(result.dataset)
    assert report.is_valid


def test_hadith_json_adapter_captures_malformed_records_without_crashing(tmp_path: Path) -> None:
    malformed_file = tmp_path / "broken_book.json"
    malformed_file.write_text(
        json.dumps(
            {
                "id": 99,
                "metadata": {"english": {"title": "Broken Sample"}},
                "chapters": ["not-an-object", {"id": 1, "bookId": 99, "english": "Ch 1"}],
                "hadiths": [
                    "not-an-object",
                    {"id": 1, "bookId": 99, "chapterId": 1, "arabic": 12345, "english": "bad"},
                    {
                        "id": 2,
                        "bookId": 99,
                        "chapterId": 1,
                        "arabic": "نَصٌّ سَلِيمٌ تَجْرِيبِيٌّ",
                        "english": {"narrator": "", "text": "Valid record survives."},
                    },
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    result = HadithJsonAdapter(malformed_file, imported_at=FIXED_TIME).load()

    assert result.skipped_records == 2
    assert len(result.dataset.chapters) == 1
    assert len(result.dataset.hadiths) == 2
    assert result.dataset.hadiths[1].arabic_text == "نَصٌّ سَلِيمٌ تَجْرِيبِيٌّ"
    assert len(result.warnings) >= 4
    # Validator flags the bad arabic_text=None record while confirming the adapter didn't crash.
    report = validate_dataset(result.dataset)
    assert any(
        i.code is IssueCode.INVALID_TEXT and i.severity is Severity.ERROR for i in report.issues
    )


def test_ifta_sunnah_adapter_reverses_chains_joins_original_and_unlinks_placeholders() -> None:
    adapter = IftaSunnahAdapter(
        FIXTURES_DIR / "ifta_sunnah_graph_sample.json",
        original_book_path=FIXTURES_DIR / "ifta_sunnah_original_sample.json",
        narrators_path=FIXTURES_DIR / "ifta_narrators_sample.json",
        source_version="graph-v7+original-v14",
        imported_at=FIXED_TIME,
    )

    result = adapter.load()
    dataset = result.dataset

    assert result.skipped_records == 0
    assert dataset.source.name == "ifta-sunnah"
    assert dataset.books[0].source_book_id == "32"
    assert [c.arabic_title for c in dataset.chapters] == [
        "كتاب الطهارة التجريبي",
        "كتاب الصلاة التجريبي",
    ]

    # Placeholder narrator IDs 0, 1, 2 are excluded; homonyms 303 and 304 are both kept.
    narrators_by_id = {n.source_narrator_id: n for n in dataset.narrators}
    assert set(narrators_by_id) == {"300", "301", "302", "303", "304"}
    assert narrators_by_id["303"].canonical_name == narrators_by_id["304"].canonical_name
    assert narrators_by_id["302"].birth_year == 120
    assert narrators_by_id["302"].death_year == 198
    # Uncertain Hijri dates must NOT be reduced to an integer year.
    assert narrators_by_id["301"].death_year is None
    assert "227 هـ ، وقيل : 228 هـ" in (narrators_by_id["301"].biography or "")
    assert narrators_by_id["304"].death_year is None
    assert "بعد 150 هـ" in (narrators_by_id["304"].biography or "")
    # Normalized Arabic name is derived without altering verbatim arabic_name.
    assert narrators_by_id["302"].arabic_name == "يحيى التجريبي"
    assert narrators_by_id["302"].normalized_arabic_name == "يحيي التجريبي"

    # Hadith 1: verbatim text with page markers/footnotes, two reversed chains (0=compiler).
    h1, h2 = dataset.hadiths
    assert h1.source_hadith_id == "900001"
    assert h1.source_chapter_id == "1"
    assert "[1/12]" in (h1.arabic_text or "")
    assert "حاشية محقّق تجريبية" in (h1.arabic_text or "")
    assert "narration_words" in h1.source_metadata
    assert len(h1.chains) == 2

    chain0 = h1.chains[0]
    assert chain0.extraction_method is ExtractionMethod.STRUCTURED_SOURCE_FIELD
    assert chain0.verification_status == "unverified"
    assert [(n.position, n.source_narrator_id) for n in chain0.narrators] == [
        (0, "300"),
        (1, "301"),
        (2, "302"),
        (3, "303"),
    ]
    assert [(n.position, n.source_narrator_id) for n in h1.chains[1].narrators] == [
        (0, "300"),
        (1, "302"),
        (2, "304"),
    ]

    # Hadith 2: placeholder narrator ID 0 is unlinked (source_narrator_id=None) and warned.
    assert h2.source_chapter_id == "2"
    h2_mentions = [
        (n.position, n.source_narrator_id, n.original_name_arabic) for n in h2.chains[0].narrators
    ]
    assert h2_mentions == [
        (0, "300", "المصنف التجريبي"),
        (1, "301", "سعيد التجريبي"),
        (2, None, "[راو لم نهتد إلى تعيينه]"),
    ]
    assert any(w.code == "placeholder_narrator" for w in result.warnings)

    # Full dataset validates with zero errors and zero warnings!
    report = validate_dataset(dataset)
    assert report.is_valid
    assert report.issues == []


def test_ifta_sunnah_adapter_graph_only_mode_and_malformed_entries(tmp_path: Path) -> None:
    malformed_graph = tmp_path / "broken_ifta.json"
    malformed_graph.write_text(
        json.dumps(
            [
                "not-a-dict",
                {
                    "mainId": 500,
                    "book": "كتاب تجريبي",
                    "hadith_text_diac": "نَصٌّ تَجْرِيبِيٌّ سَلِيمٌ",
                    "chain_of_narrators": ["bad-chain", [[401, "راوٍ"], 12345]],
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    adapter = IftaSunnahAdapter(
        malformed_graph,
        book_id="99",
        source_version="graph-v7",
        imported_at=FIXED_TIME,
    )
    result = adapter.load()

    assert result.skipped_records == 1
    assert len(result.dataset.hadiths) == 1
    assert result.dataset.hadiths[0].source_chapter_id is None
    assert len(result.dataset.hadiths[0].chains) == 1
    assert result.dataset.hadiths[0].chains[0].narrators[0].source_narrator_id == "401"
    assert any(w.code == "malformed_record" for w in result.warnings)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("198", 198),
        ("198 هـ", 198),
        ("٢٢٠ هـ", 220),
        ("220 هـ ، وقيل : 221 هـ", None),
        ("بعد 150 هـ", None),
        ("قبل 200", None),
        ("190-195", None),
        ("نحو 180 هـ", None),
        (None, None),
        ("   ", None),
    ],
)
def test_parse_unambiguous_hijri_year_never_reduces_uncertain_dates(
    raw: str | None, expected: int | None
) -> None:
    assert parse_unambiguous_hijri_year(raw) == expected
