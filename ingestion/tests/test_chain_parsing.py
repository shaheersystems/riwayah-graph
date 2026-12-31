"""Tests for structured and experimental Isnad chain extraction."""

from __future__ import annotations

import pytest

from parsing import (
    ExperimentalChainExtractor,
    RegexDelimiterChainExtractor,
    StructuredChainExtractor,
    StructuredNarratorInput,
    extract_transmission_term,
)
from validation import ExtractionMethod


@pytest.mark.parametrize(
    ("raw", "expected_term", "expected_name"),
    [
        ("حَدَّثَنَا مُوسَى بْنُ إِسْمَاعِيلَ", "حَدَّثَنَا", "مُوسَى بْنُ إِسْمَاعِيلَ"),
        ("وَأَخْبَرَنَا الْوَلِيدُ بْنُ مُسْلِمٍ", "وَأَخْبَرَنَا", "الْوَلِيدُ بْنُ مُسْلِمٍ"),
        ("عَنْ طَلْحَةَ بْنِ أَبِي قَنَانٍ", "عَنْ", "طَلْحَةَ بْنِ أَبِي قَنَانٍ"),
        ("سَمِعْتُ أَنَسَ بْنَ مَالِكٍ", "سَمِعْتُ", "أَنَسَ بْنَ مَالِكٍ"),
        ("قَرَأْتُ عَلَى مَالِكٍ", "قَرَأْتُ عَلَى", "مَالِكٍ"),
        ("Narrated Malik ibn Anas", "Narrated", "Malik ibn Anas"),
        ("on the authority of Ibn Umar", "on the authority of", "Ibn Umar"),
        # Plain narrator name with no transmission term stays untouched.
        ("مَالِكُ بْنُ أَنَسٍ", None, "مَالِكُ بْنُ أَنَسٍ"),
        # Must not misread 'عن' inside a word starting with ع+ن (e.g. عنبسة).
        ("عَنْبَسَةُ بْنُ سَعِيدٍ", None, "عَنْبَسَةُ بْنُ سَعِيدٍ"),
    ],
)
def test_extract_transmission_term_preserves_verbatim_spelling(
    raw: str, expected_term: str | None, expected_name: str
) -> None:
    term, name = extract_transmission_term(raw)
    assert term == expected_term
    assert name == expected_name


def test_structured_extractor_preserves_compiler_first_order_as_zero_based() -> None:
    extractor = StructuredChainExtractor()
    mentions = [
        StructuredNarratorInput(
            original_name_arabic="مُوسَى بْنُ إِسْمَاعِيلَ",
            source_narrator_id="6401",
            transmission_term="حَدَّثَنَا",
        ),
        StructuredNarratorInput(
            original_name_arabic="حَمَّادُ بْنُ سَلَمَةَ",
            source_narrator_id="1620",
            transmission_term="حَدَّثَنَا",
        ),
        StructuredNarratorInput(
            original_name_arabic="هِشَامُ بْنُ حَسَّانَ",
            source_narrator_id="6690",
            transmission_term="أَخْبَرَنَا",
        ),
    ]

    chain = extractor.extract(mentions, source_chain_id="0", direction="compiler_first")

    assert chain.extraction_method is ExtractionMethod.STRUCTURED_SOURCE_FIELD
    assert chain.verification_status == "unverified"
    assert [n.position for n in chain.narrators] == [0, 1, 2]
    assert [n.original_name_arabic for n in chain.narrators] == [
        "مُوسَى بْنُ إِسْمَاعِيلَ",
        "حَمَّادُ بْنُ سَلَمَةَ",
        "هِشَامُ بْنُ حَسَّانَ",
    ]
    assert [n.transmission_term for n in chain.narrators] == ["حَدَّثَنَا", "حَدَّثَنَا", "أَخْبَرَنَا"]


def test_structured_extractor_reverses_earliest_first_chains_so_compiler_is_zero() -> None:
    extractor = StructuredChainExtractor()
    # Ifta Sunnah style: earliest authority first, compiler last.
    mentions = [
        StructuredNarratorInput(original_name_arabic="الراوي الأول", source_narrator_id="101"),
        StructuredNarratorInput(original_name_arabic="الراوي الثاني", source_narrator_id="102"),
        StructuredNarratorInput(original_name_arabic="المصنف", source_narrator_id="103"),
    ]

    chain = extractor.extract(mentions, source_chain_id="0", direction="earliest_first")

    actual = [(n.position, n.source_narrator_id, n.original_name_arabic) for n in chain.narrators]
    assert actual == [
        (0, "103", "المصنف"),
        (1, "102", "الراوي الثاني"),
        (2, "101", "الراوي الأول"),
    ]


def test_structured_extractor_normalizes_one_based_explicit_positions_to_zero_based() -> None:
    extractor = StructuredChainExtractor()
    mentions = [
        StructuredNarratorInput(original_name_arabic="الراوي الثالث", position=3),
        StructuredNarratorInput(original_name_arabic="الراوي الأول", position=1),
        StructuredNarratorInput(original_name_arabic="الراوي الثاني", position=2),
    ]

    chain = extractor.extract(mentions, source_chain_id="1", position_base=1)

    assert [(n.position, n.original_name_arabic) for n in chain.narrators] == [
        (0, "الراوي الأول"),
        (1, "الراوي الثاني"),
        (2, "الراوي الثالث"),
    ]


def test_structured_extractor_unlinks_placeholder_narrator_ids_while_keeping_name() -> None:
    extractor = StructuredChainExtractor()
    mentions = [
        StructuredNarratorInput(
            original_name_arabic="[راو لم نهتد إلى تعيينه]",
            source_narrator_id="0",
        ),
        StructuredNarratorInput(original_name_arabic="الراوي المعروف", source_narrator_id="55"),
    ]

    chain = extractor.extract(
        mentions,
        source_chain_id="0",
        placeholder_narrator_ids=frozenset({"0", "1", "2"}),
    )

    assert chain.narrators[0].source_narrator_id is None
    assert chain.narrators[0].original_name_arabic == "[راو لم نهتد إلى تعيينه]"
    assert chain.narrators[1].source_narrator_id == "55"


def test_structured_extractor_can_split_embedded_transmission_terms() -> None:
    extractor = StructuredChainExtractor()
    mentions = [
        StructuredNarratorInput(original_name_arabic="حَدَّثَنَا سُفْيَانُ"),
        StructuredNarratorInput(original_name_arabic="عَنِ الزُّهْرِيِّ"),
    ]

    chain = extractor.extract(mentions, source_chain_id="0", extract_terms_from_names=True)

    assert [(n.transmission_term, n.original_name_arabic) for n in chain.narrators] == [
        ("حَدَّثَنَا", "سُفْيَانُ"),
        ("عَنِ", "الزُّهْرِيِّ"),
    ]


def test_experimental_extractor_parses_arabic_chain_and_tags_unverified_automated() -> None:
    extractor: ExperimentalChainExtractor = RegexDelimiterChainExtractor()
    text = (
        "حَدَّثَنَا عَبْدُ اللَّهِ بْنُ يُوسُفَ ، قَالَ : أَخْبَرَنَا مَالِكٌ ، "
        "عَنِ ابْنِ شِهَابٍ ، عَنْ عُرْوَةَ ، أَنَّ النَّبِيَّ صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ "
        "قَالَ نَصًّا تَجْرِيبِيًّا."
    )

    result = extractor.extract(arabic_text=text, source_chain_id="exp-0")

    assert result.status == "extracted"
    assert result.automated_extraction is True
    assert result.verification_status == "unverified"
    assert len(result.chains) == 1

    chain = result.chains[0]
    assert chain.extraction_method is ExtractionMethod.EXPERIMENTAL_TEXT_PARSER
    assert chain.verification_status == "unverified"
    assert chain.extraction_confidence is not None
    assert 0.0 < chain.extraction_confidence < 1.0
    assert [(n.position, n.transmission_term, n.original_name_arabic) for n in chain.narrators] == [
        (0, "حَدَّثَنَا", "عَبْدُ اللَّهِ بْنُ يُوسُفَ"),
        (1, "أَخْبَرَنَا", "مَالِكٌ"),
        (2, "عَنِ", "ابْنِ شِهَابٍ"),
        (3, "عَنْ", "عُرْوَةَ"),
    ]
    assert all(n.source_narrator_id is None for n in chain.narrators)


def test_experimental_extractor_refuses_to_fabricate_when_tahwil_branch_detected() -> None:
    extractor = RegexDelimiterChainExtractor()
    text = (
        "حَدَّثَنَا مُحَمَّدٌ ، أَخْبَرَنَا مَالِكٌ ، ح وَحَدَّثَنَا أَحْمَدُ ، عَنْ نَافِعٍ ، أَنَّ النَّبِيَّ صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ قَالَ كَذَا."
    )

    result = extractor.extract(arabic_text=text)

    assert result.status == "ambiguous"
    assert result.chains == ()
    assert any("tahwil" in warning.lower() for warning in result.warnings)


def test_experimental_extractor_does_not_fabricate_for_single_english_narrator() -> None:
    extractor = RegexDelimiterChainExtractor()

    result = extractor.extract(
        arabic_text="لَیْسَ الْخَبَرُ کَالْمُعَایَنَةِ",
        english_narrator="Narrated 'Umar bin Al-Khattab:",
        english_text="The report is not like witnessing.",
    )

    assert result.status == "empty"
    assert result.chains == ()
    assert result.warnings


def test_experimental_extractor_parses_explicit_multi_step_english_chain() -> None:
    extractor = RegexDelimiterChainExtractor()

    result = extractor.extract(
        english_narrator="Narrated Malik from Nafi on the authority of Ibn Umar"
    )

    assert result.status == "extracted"
    chain = result.chains[0]
    assert chain.extraction_method is ExtractionMethod.EXPERIMENTAL_TEXT_PARSER
    assert chain.verification_status == "unverified"
    assert chain.extraction_confidence == 0.35
    assert [(n.position, n.transmission_term, n.original_name) for n in chain.narrators] == [
        (0, "Narrated", "Malik"),
        (1, "from", "Nafi"),
        (2, "on the authority of", "Ibn Umar"),
    ]


def test_experimental_extractor_flags_matn_overflow_as_ambiguous() -> None:
    extractor = RegexDelimiterChainExtractor()
    # Second transmission term occurs inside a long narrative sentence with no Matn marker.
    text = (
        "حَدَّثَنَا زَيْدٌ عَنْ رَجُلٍ كَانَ يَسِيرُ فِي السُّوقِ مَعَ أَصْحَابِهِ "
        "وَيَتَحَدَّثُ مَعَهُمْ فِي مَسَائِلَ كَثِيرَةٍ وَطَوِيلَةٍ جِدًّا بِلَا انْقِطَاعٍ"
    )

    result = extractor.extract(arabic_text=text)

    assert result.status == "ambiguous"
    assert result.chains == ()
