"""Tests for non-destructive Arabic text normalization utilities."""

from __future__ import annotations

import pytest

from normalization import (
    names_match_normalized,
    normalize_alef,
    normalize_for_matching,
    normalize_ta_marbuta,
    normalize_whitespace,
    normalize_ya,
    strip_punctuation,
    strip_tashkeel,
    strip_tatweel,
    tokenize_for_matching,
)


def test_strip_tashkeel_removes_harakat_shadda_sukun_tanwin_and_dagger_alef() -> None:
    vocalized = "حَدَّثَنَا أَبُو هُرَيْرَةَ رَضِيَ اللَّهُ عَنْهُ هَٰذَا كِتَابٌ"
    assert strip_tashkeel(vocalized) == "حدثنا أبو هريرة رضي الله عنه هذا كتاب"


def test_normalize_alef_unifies_hamza_madda_and_wasla_variants() -> None:
    assert normalize_alef("أَحْمَد إِبْرَاهِيم آدَم ٱبْن") == "اَحْمَد اِبْرَاهِيم ادَم ابْن"


def test_normalize_ya_unifies_alif_maqsura_and_farsi_yeh() -> None:
    # Includes Farsi yeh (U+06CC) found in hadith-json's shahwaliullah40.json.
    assert normalize_ya("موسى عيسى لَیْسَ یَحْیَى") == "موسي عيسي لَيْسَ يَحْيَي"


def test_normalize_ta_marbuta_unifies_to_ha() -> None:
    assert normalize_ta_marbuta("عائشة فاطمة طهارة") == "عائشه فاطمه طهاره"


def test_strip_tatweel_removes_kashida_only() -> None:
    assert strip_tatweel("مـحـمـد بـــن شـــهاب") == "محمد بن شهاب"


def test_normalize_whitespace_collapses_newlines_tabs_and_nbsp() -> None:
    raw = "  حدثنا\t\tأحمد\r\n\u00a0بن   حنبل  \n"
    assert normalize_whitespace(raw) == "حدثنا أحمد بن حنبل"


def test_strip_punctuation_handles_arabic_and_latin_marks_without_fusing_words() -> None:
    raw = "«مُحَمَّد»،(الزُّهْرِيُّ)؛أحمد:مالك؟"
    assert strip_punctuation(raw) == "مُحَمَّد الزُّهْرِيُّ أحمد مالك"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (
            "  أَبُو هُرَيْرَةَ ، عَبْدُ الرَّحْمَٰنِ بْنُ صَخْرٍ  ",
            "ابو هريره عبد الرحمن بن صخر",
        ),
        (
            "مُـوسَـى بْنُ إِسْمَاعِيلَ — التَّبُوذَكِيُّ",
            "موسي بن اسماعيل التبوذكي",
        ),
        (
            # Persian/Urdu yeh (U+06CC) and kaf (U+06A9) as seen in real hadith-json files.
            "لَیْسَ الْخَبَرُ کَالْمُعَایَنَةِ",
            "ليس الخبر كالمعاينه",
        ),
        (
            # Arabic presentation form ligature lam-alef (U+FEFB) and zero-width marks.
            "\u200f\ufefb إلَٰهَ\u200c إِلَّا اللَّهُ",
            "لا اله الا الله",
        ),
        (
            "  Al-Bukhārī, Muhammad ibn Isma'il! ",
            "al bukhārī muhammad ibn isma il",
        ),
        ("   ، ؛ ؟ —   ", ""),
    ],
)
def test_normalize_for_matching_is_deterministic_and_handles_all_variants(
    raw: str, expected: str
) -> None:
    first = normalize_for_matching(raw)
    second = normalize_for_matching(raw)
    assert first == expected
    assert second == expected
    # Idempotence: normalizing an already-normalized key produces the same result.
    assert normalize_for_matching(first) == first


def test_normalization_never_mutates_caller_record() -> None:
    original_arabic = "حَدَّثَنَا مُوسَى بْنُ إِسْمَاعِيلَ ، قَالَ : أَخْبَرَنَا حَمَّادٌ"
    record = {"arabic": original_arabic, "narrator": "أَبُو دَاوُدَ"}

    normalized_text = normalize_for_matching(record["arabic"])
    normalized_narrator = normalize_for_matching(record["narrator"])

    assert record == {"arabic": original_arabic, "narrator": "أَبُو دَاوُدَ"}
    assert normalized_text != record["arabic"]
    assert normalized_narrator == "ابو داود"


def test_matching_helpers_tokenize_and_compare_safely() -> None:
    assert tokenize_for_matching("مُوسَى بْنُ إِسْمَاعِيلَ") == ("موسي", "بن", "اسماعيل")
    assert tokenize_for_matching("   ،   ") == ()
    assert names_match_normalized("أَبُو هُرَيْرَةَ", "ابو هريره") is True
    assert names_match_normalized("مُوسَى", "موسى") is True
    assert names_match_normalized("مُوسَى", "عِيسَى") is False
    # Blank or punctuation-only inputs never falsely match each other.
    assert names_match_normalized("   ", "،؛") is False
