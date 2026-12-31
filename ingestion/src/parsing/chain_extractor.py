"""Ordered Isnad chain extraction for structured and unstructured Hadith sources.

Ordering convention (standardized across the entire ingestion pipeline):
- ``chain_narrators.position`` is always **0-based**.
- Position ``0`` is the narrator mention **nearest the compiler**.
- Each subsequent position ``k + 1`` is the teacher/authority from whom position ``k`` transmitted.
- Sources that store chains in the opposite order (earliest authority first, compiler last — such
  as Ifta Sunnah and isnad-chrono) must specify ``direction="earliest_first"`` so the extractor
  reverses them deterministically.

Provenance & honesty rules:
- Neither structured extraction nor experimental text parsing implies scholarly verification.
  All emitted chains carry ``verification_status = "unverified"``.
- Experimental text extraction never fabricates narrator links when a chain is absent, contains
  only a single narrator, or is structurally ambiguous (such as multi-path tahwil ``ح`` chains).
"""

from __future__ import annotations

import re
from abc import ABC, abstractmethod
from collections.abc import Sequence
from collections.abc import Set as AbstractSet
from dataclasses import dataclass
from typing import Literal

from normalization.arabic import normalize_for_matching, normalize_whitespace
from validation.models import ExtractionMethod, IngestedChain, IngestedChainNarrator

ChainDirection = Literal["compiler_first", "earliest_first"]
ExperimentalExtractionStatus = Literal["extracted", "empty", "ambiguous"]

# Arabic letter/mark character classes for safe word-boundary checks (prevents backtracking
# onto diacritics to falsely match prefixes like 'عن' inside 'عَنْبَسَةُ').
_ARABIC_WORD_CHAR = r"[\u0610-\u061a\u0621-\u063a\u0640-\u065f\u0670-\u06d3\u06d5]"
_OPT_MARKS = r"[\u0610-\u061a\u0640\u064b-\u065f\u0670]*"


def _arabic_term_pattern(term: str) -> str:
    """Build a diacritic- and alef/ya-tolerant regex fragment for an Arabic phrase."""
    alef_class = "[اأإآٱ]"
    ya_class = "[يىی]"
    ta_class = "[ةه]"
    parts: list[str] = []
    for ch in term:
        if ch.isspace():
            parts.append(r"\s+")
        elif ch in "اأإآٱ":
            parts.append(alef_class + _OPT_MARKS)
        elif ch in "يىی":
            parts.append(ya_class + _OPT_MARKS)
        elif ch in "ةه":
            parts.append(ta_class + _OPT_MARKS)
        else:
            parts.append(re.escape(ch) + _OPT_MARKS)
    return "".join(parts)


# Ordered longest-first so multi-word phrases match before shorter prefixes.
ARABIC_TRANSMISSION_TERMS: tuple[str, ...] = (
    "حدثنا به",
    "حدثني به",
    "أخبرنا به",
    "أخبرني به",
    "قرأت على",
    "قرئ على",
    "كتب إلي",
    "كتب إلى",
    "سمعت من",
    "قال لي",
    "حدثنا",
    "حدثني",
    "أخبرناه",
    "أخبرنا",
    "أخبرني",
    "أنبأنا",
    "أنبأني",
    "سمعت",
    "ناولني",
    "إجازة",
    "ثنا",
    "أبنا",
    "سمع",
    "عن",
)

# Terms allowed when extracting a leading term from an individual structured mention string.
_LEADING_ARABIC_TERMS: tuple[str, ...] = (*ARABIC_TRANSMISSION_TERMS, "قال", "نا", "أنا")

ENGLISH_TRANSMISSION_TERMS: tuple[str, ...] = (
    "on the authority of",
    "reported from",
    "narrated from",
    "heard from",
    "narrated by",
    "reported by",
    "informed us",
    "told us",
    "narrated",
    "reported",
    "from",
)

# Optional conjunction prefix (و / ف) before an Arabic transmission term in running text.
_CONJUNCTION_PREFIX = rf"(?:[وف]{_OPT_MARKS})?"

_ARABIC_TERM_ALT = "|".join(_arabic_term_pattern(term) for term in ARABIC_TRANSMISSION_TERMS)
_ARABIC_CHAIN_TERM_RE = re.compile(
    rf"(?<!{_ARABIC_WORD_CHAR})(?P<term>{_CONJUNCTION_PREFIX}(?:{_ARABIC_TERM_ALT}))(?!{_ARABIC_WORD_CHAR})"
)

_LEADING_ARABIC_ALT = "|".join(_arabic_term_pattern(term) for term in _LEADING_ARABIC_TERMS)
_LEADING_ARABIC_TERM_RE = re.compile(
    rf"^\s*(?P<term>{_CONJUNCTION_PREFIX}(?:{_LEADING_ARABIC_ALT}))(?!{_ARABIC_WORD_CHAR})[\s:،؛\-–—]+"
)

_LEADING_ENGLISH_ALT = "|".join(re.escape(term) for term in ENGLISH_TRANSMISSION_TERMS)
_LEADING_ENGLISH_TERM_RE = re.compile(
    rf"^\s*(?P<term>{_LEADING_ENGLISH_ALT})\b[\s:,\-–—]*",
    re.IGNORECASE,
)

# Matn boundary phrases that mark the transition from Isnad to prophetic report body.
_MATN_BOUNDARY_PHRASES: tuple[str, ...] = (
    "أن رسول الله",
    "أن النبي",
    "عن رسول الله",
    "عن النبي",
    "قال رسول الله",
    "قال النبي",
    "سمعت رسول الله",
    "سمعت النبي",
    "صلى الله عليه وسلم",
    "أنه سمع النبي",
    "أنه سمع رسول الله",
)
_MATN_BOUNDARY_RE = re.compile(
    "|".join(
        rf"(?<!{_ARABIC_WORD_CHAR}){_arabic_term_pattern(phrase)}(?!{_ARABIC_WORD_CHAR})"
        for phrase in _MATN_BOUNDARY_PHRASES
    )
)

# Standalone tahwil (ح) switch marker indicating a merged/branching multi-path Isnad.
_TAHWIL_RE = re.compile(rf"(?:^|[\s،؛.:\-\(\[\]])ح{_OPT_MARKS}(?:$|[\s،؛.:\-\)\]])")

# Trailing speech verb ("قال" / "قالت" / "قالا" / "يقول") bridging two clauses in Arabic Isnads.
_TRAILING_SPEECH_VERB_RE = re.compile(
    rf"[\s،؛.:]*(?:{_arabic_term_pattern('قالا')}|{_arabic_term_pattern('قالت')}|{_arabic_term_pattern('قال')}|{_arabic_term_pattern('يقول')}|{_arabic_term_pattern('أنه')}|{_arabic_term_pattern('أنها')})[\s،؛.:]*$"
)

# Footnote numbers like "(5)" or "[1/71]" and outer punctuation around extracted narrator names.
_FOOTNOTE_MARKER_RE = re.compile(r"\(\s*\d+\s*\)|\[\s*\d+(?:/\d+)?\s*\]")
_EDGE_PUNCTUATION = " \t\r\n،؛:.؟!,;-\u2013\u2014\"'«»()[]"

# English multi-step chain delimiters (e.g. "Narrated X from Y on the authority of Z").
_ENGLISH_CHAIN_DELIM_RE = re.compile(
    r"\b(?P<term>on the authority of|reported from|narrated from|heard from|from)\b",
    re.IGNORECASE,
)

# Safety guard: segments longer than this almost certainly contain leaked Matn text.
_MAX_EXPERIMENTAL_MENTION_WORDS = 12


def extract_transmission_term(text: str) -> tuple[str | None, str]:
    """Split a leading Arabic or English transmission term from a narrator mention string.

    Returns ``(verbatim_term, remaining_name)``. Preserves original spelling and diacritics.
    """
    stripped = text.strip()
    if not stripped:
        return None, ""

    arabic_match = _LEADING_ARABIC_TERM_RE.match(stripped)
    if arabic_match is not None:
        term = arabic_match.group("term").strip()
        remainder = stripped[arabic_match.end() :].strip(_EDGE_PUNCTUATION)
        return term, remainder

    english_match = _LEADING_ENGLISH_TERM_RE.match(stripped)
    if english_match is not None:
        term = english_match.group("term").strip()
        remainder = stripped[english_match.end() :].strip(_EDGE_PUNCTUATION)
        return term, remainder

    return None, stripped


@dataclass(frozen=True, slots=True)
class StructuredNarratorInput:
    """Single narrator mention supplied by a structured source dataset."""

    original_name: str | None = None
    original_name_arabic: str | None = None
    source_narrator_id: str | None = None
    transmission_term: str | None = None
    position: int | None = None
    extraction_confidence: float | None = None


class StructuredChainExtractor:
    """Build ordered 0-based ``IngestedChain`` objects from structured narrator sequences."""

    def extract(
        self,
        mentions: Sequence[StructuredNarratorInput],
        *,
        source_chain_id: str | None,
        direction: ChainDirection = "compiler_first",
        position_base: Literal[0, 1] = 0,
        original_chain_text: str | None = None,
        extraction_confidence: float | None = 1.0,
        placeholder_narrator_ids: AbstractSet[str] = frozenset(),
        extract_terms_from_names: bool = False,
    ) -> IngestedChain:
        """Convert structured narrator entries into a canonical 0-based ``IngestedChain``.

        - If entries omit ``position``, positions are assigned ``0..n-1`` after applying
          ``direction`` (reversing when ``direction == "earliest_first"``).
        - If entries supply explicit ``position`` values, ``position_base=1`` shifts them down by 1
          to 0-based positions while preserving any source gaps/duplicates for the validator.
        - Any ``source_narrator_id`` in ``placeholder_narrator_ids`` is unlinked (set to ``None``)
          while retaining the mention's original name verbatim.
        """
        ordered = list(mentions)
        has_explicit_positions = any(m.position is not None for m in ordered)

        if has_explicit_positions and all(m.position is not None for m in ordered):
            ordered.sort(key=lambda m: m.position if m.position is not None else 0)

        if direction == "earliest_first":
            ordered.reverse()

        chain_narrators: list[IngestedChainNarrator] = []
        for idx, mention in enumerate(ordered):
            if has_explicit_positions and direction == "compiler_first":
                assert mention.position is not None
                position = mention.position - position_base
            else:
                position = idx

            name = mention.original_name
            arabic_name = mention.original_name_arabic
            term = mention.transmission_term

            if extract_terms_from_names and term is None:
                if arabic_name:
                    extracted_term, remainder = extract_transmission_term(arabic_name)
                    if extracted_term and remainder:
                        term = extracted_term
                        arabic_name = remainder
                elif name:
                    extracted_term, remainder = extract_transmission_term(name)
                    if extracted_term and remainder:
                        term = extracted_term
                        name = remainder

            narrator_id = mention.source_narrator_id
            if narrator_id is not None and narrator_id in placeholder_narrator_ids:
                narrator_id = None

            chain_narrators.append(
                IngestedChainNarrator(
                    position=position,
                    original_name=name,
                    original_name_arabic=arabic_name,
                    source_narrator_id=narrator_id,
                    transmission_term=term,
                    extraction_confidence=(
                        mention.extraction_confidence
                        if mention.extraction_confidence is not None
                        else extraction_confidence
                    ),
                )
            )

        return IngestedChain(
            source_chain_id=source_chain_id,
            extraction_method=ExtractionMethod.STRUCTURED_SOURCE_FIELD,
            narrators=chain_narrators,
            original_chain_text=original_chain_text,
            extraction_confidence=extraction_confidence,
            verification_status="unverified",
        )


@dataclass(frozen=True, slots=True)
class ExperimentalExtractionResult:
    """Outcome of automated, unverified experimental chain extraction on unstructured text."""

    status: ExperimentalExtractionStatus
    chains: tuple[IngestedChain, ...] = ()
    warnings: tuple[str, ...] = ()
    extraction_method: ExtractionMethod = ExtractionMethod.EXPERIMENTAL_TEXT_PARSER
    automated_extraction: Literal[True] = True
    verification_status: Literal["unverified"] = "unverified"


class ExperimentalChainExtractor(ABC):
    """Interface for experimental chain extractors operating on unstructured Hadith text."""

    @abstractmethod
    def extract(
        self,
        *,
        arabic_text: str | None = None,
        english_narrator: str | None = None,
        english_text: str | None = None,
        source_chain_id: str = "0",
    ) -> ExperimentalExtractionResult:
        """Attempt automated extraction; emit empty/ambiguous result rather than fabricating."""


class RegexDelimiterChainExtractor(ExperimentalChainExtractor):
    """Deterministic regex/delimiter experimental extractor for unstructured Arabic/English text.

    Always tags emitted chains with ``extraction_method=ExtractionMethod.EXPERIMENTAL_TEXT_PARSER``,
    ``verification_status = "unverified"``, and strictly bounded confidence (``<= max_confidence``).
    Never uses LLMs or invents narrator links when text is ambiguous or lacks a multi-step chain.
    """

    def __init__(
        self,
        *,
        max_confidence: float = 0.55,
        english_confidence: float = 0.35,
        min_narrators: int = 2,
    ) -> None:
        if not 0.0 < max_confidence < 1.0:
            raise ValueError("max_confidence for experimental extraction must be in (0, 1)")
        if not 0.0 < english_confidence <= max_confidence:
            raise ValueError("english_confidence must be in (0, max_confidence]")
        if min_narrators < 2:
            raise ValueError("min_narrators must be at least 2 to avoid fabricating chains")
        self._max_confidence = max_confidence
        self._english_confidence = english_confidence
        self._min_narrators = min_narrators

    def extract(
        self,
        *,
        arabic_text: str | None = None,
        english_narrator: str | None = None,
        english_text: str | None = None,
        source_chain_id: str = "0",
    ) -> ExperimentalExtractionResult:
        if arabic_text and arabic_text.strip():
            arabic_result = self._extract_arabic(arabic_text, source_chain_id=source_chain_id)
            if arabic_result.status in ("extracted", "ambiguous"):
                return arabic_result

        if english_narrator and english_narrator.strip():
            english_result = self._extract_english(
                english_narrator, source_chain_id=source_chain_id
            )
            if english_result.status in ("extracted", "ambiguous"):
                return english_result

        if english_text and english_text.strip():
            # Only inspect the opening sentence/clause before a colon or quote.
            head = re.split(r"[\":\n]", english_text, maxsplit=1)[0]
            if head.strip():
                english_text_result = self._extract_english(head, source_chain_id=source_chain_id)
                if english_text_result.status in ("extracted", "ambiguous"):
                    return english_text_result

        return ExperimentalExtractionResult(
            status="empty",
            warnings=(
                "Experimental automated extraction (unverified): no reliable multi-narrator "
                "transmission chain detected; skipped without fabricating links.",
            ),
        )

    def _extract_arabic(
        self, arabic_text: str, *, source_chain_id: str
    ) -> ExperimentalExtractionResult:
        matn_match = _MATN_BOUNDARY_RE.search(arabic_text)
        has_matn_boundary = matn_match is not None
        prefix = arabic_text[: matn_match.start()] if matn_match is not None else arabic_text

        matches = list(_ARABIC_CHAIN_TERM_RE.finditer(prefix))
        if len(matches) < self._min_narrators:
            return ExperimentalExtractionResult(
                status="empty",
                warnings=(
                    "Experimental automated extraction (unverified): fewer than "
                    f"{self._min_narrators} Arabic transmission terms found before Matn.",
                ),
            )

        isnad_slice = prefix[matches[0].start() :].strip()
        if _TAHWIL_RE.search(isnad_slice):
            return ExperimentalExtractionResult(
                status="ambiguous",
                warnings=(
                    "Experimental automated extraction (unverified): tahwil (ح) multi-path "
                    "chain marker detected; emitted empty result to avoid fabricating links.",
                ),
            )

        mentions: list[IngestedChainNarrator] = []
        confidence = (
            self._max_confidence if has_matn_boundary else round(self._max_confidence * 0.75, 2)
        )

        for idx, match in enumerate(matches):
            term_verbatim = match.group("term").strip()
            segment_start = match.end()
            segment_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(prefix)
            raw_segment = prefix[segment_start:segment_end]

            cleaned = _clean_arabic_mention(raw_segment)
            if not cleaned:
                return ExperimentalExtractionResult(
                    status="ambiguous",
                    warnings=(
                        "Experimental automated extraction (unverified): empty narrator segment "
                        f"after transmission term {term_verbatim!r}; skipped to avoid fabrication.",
                    ),
                )

            word_count = len(cleaned.split())
            if word_count > _MAX_EXPERIMENTAL_MENTION_WORDS:
                return ExperimentalExtractionResult(
                    status="ambiguous",
                    warnings=(
                        "Experimental automated extraction (unverified): narrator segment "
                        f"exceeds {_MAX_EXPERIMENTAL_MENTION_WORDS} words (likely Matn overlap); "
                        "skipped to avoid fabricating links.",
                    ),
                )

            if not normalize_for_matching(cleaned):
                return ExperimentalExtractionResult(
                    status="ambiguous",
                    warnings=(
                        "Experimental automated extraction (unverified): narrator segment "
                        "contained no usable characters; skipped.",
                    ),
                )

            mentions.append(
                IngestedChainNarrator(
                    position=idx,
                    original_name_arabic=cleaned,
                    source_narrator_id=None,
                    transmission_term=term_verbatim,
                    extraction_confidence=confidence,
                )
            )

        if len(mentions) < self._min_narrators:
            return ExperimentalExtractionResult(
                status="empty",
                warnings=(
                    "Experimental automated extraction (unverified): insufficient narrator "
                    "mentions extracted.",
                ),
            )

        chain = IngestedChain(
            source_chain_id=source_chain_id,
            extraction_method=ExtractionMethod.EXPERIMENTAL_TEXT_PARSER,
            narrators=mentions,
            original_chain_text=isnad_slice,
            extraction_confidence=confidence,
            verification_status="unverified",
        )
        return ExperimentalExtractionResult(
            status="extracted",
            chains=(chain,),
            warnings=(
                "Chain produced by automated experimental text parser (unverified); "
                "not scholarly verification.",
            ),
        )

    def _extract_english(self, text: str, *, source_chain_id: str) -> ExperimentalExtractionResult:
        delimiters = list(_ENGLISH_CHAIN_DELIM_RE.finditer(text))
        if not delimiters:
            return ExperimentalExtractionResult(
                status="empty",
                warnings=(
                    "Experimental automated extraction (unverified): English narrator field "
                    "contains no multi-step chain delimiters.",
                ),
            )

        # First segment precedes the first delimiter; remaining segments follow each delimiter.
        raw_parts: list[tuple[str | None, str]] = []
        first_chunk = text[: delimiters[0].start()].strip(_EDGE_PUNCTUATION)
        leading_term, first_name = extract_transmission_term(first_chunk)
        raw_parts.append((leading_term, first_name))

        for idx, delim in enumerate(delimiters):
            term = delim.group("term").strip()
            seg_start = delim.end()
            seg_end = delimiters[idx + 1].start() if idx + 1 < len(delimiters) else len(text)
            seg_name = normalize_whitespace(text[seg_start:seg_end].strip(_EDGE_PUNCTUATION))
            raw_parts.append((term, seg_name))

        mentions: list[IngestedChainNarrator] = []
        for idx, (term, name) in enumerate(raw_parts):
            cleaned = normalize_whitespace(name.strip(_EDGE_PUNCTUATION))
            if not cleaned:
                return ExperimentalExtractionResult(
                    status="ambiguous",
                    warnings=(
                        "Experimental automated extraction (unverified): blank English narrator "
                        "segment; skipped to avoid fabricating links.",
                    ),
                )
            if len(cleaned.split()) > _MAX_EXPERIMENTAL_MENTION_WORDS:
                return ExperimentalExtractionResult(
                    status="ambiguous",
                    warnings=(
                        "Experimental automated extraction (unverified): English segment too long "
                        "(likely Matn overlap); skipped.",
                    ),
                )
            mentions.append(
                IngestedChainNarrator(
                    position=idx,
                    original_name=cleaned,
                    source_narrator_id=None,
                    transmission_term=term,
                    extraction_confidence=self._english_confidence,
                )
            )

        if len(mentions) < self._min_narrators:
            return ExperimentalExtractionResult(
                status="empty",
                warnings=(
                    "Experimental automated extraction (unverified): fewer than "
                    f"{self._min_narrators} narrators in English text.",
                ),
            )

        chain = IngestedChain(
            source_chain_id=source_chain_id,
            extraction_method=ExtractionMethod.EXPERIMENTAL_TEXT_PARSER,
            narrators=mentions,
            original_chain_text=text.strip(),
            extraction_confidence=self._english_confidence,
            verification_status="unverified",
        )
        return ExperimentalExtractionResult(
            status="extracted",
            chains=(chain,),
            warnings=(
                "Chain produced by automated experimental English text parser (unverified); "
                "not scholarly verification.",
            ),
        )


def _clean_arabic_mention(segment: str) -> str:
    """Trim footnotes, trailing speech-bridge verbs, and edge punctuation while keeping spelling."""
    cleaned = _FOOTNOTE_MARKER_RE.sub(" ", segment)
    cleaned = cleaned.strip(_EDGE_PUNCTUATION)
    cleaned = _TRAILING_SPEECH_VERB_RE.sub("", cleaned)
    cleaned = cleaned.strip(_EDGE_PUNCTUATION)
    return normalize_whitespace(cleaned)
