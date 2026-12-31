"""Deterministic, non-destructive Arabic text normalization helpers.

Every function in this module is pure and returns a new string without modifying any caller-owned
values. Normalized output is intended strictly for matching, lookup, and indexing — never as a
replacement for original Arabic Hadith text or original narrator spellings.
"""

from __future__ import annotations

import re
import unicodedata

# Arabic harakat, tanwin, shadda, sukun, superscript alef, and Quranic combining marks.
_TASHKEEL_RE = re.compile(
    "[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]"
)

# Zero-width and directional formatting characters that frequently leak from copied Arabic text.
_FORMAT_MARKS_RE = re.compile("[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")

_ALEF_TABLE = str.maketrans(
    {
        "\u0622": "\u0627",  # آ ALEF WITH MADDA ABOVE -> ا
        "\u0623": "\u0627",  # أ ALEF WITH HAMZA ABOVE -> ا
        "\u0625": "\u0627",  # إ ALEF WITH HAMZA BELOW -> ا
        "\u0671": "\u0627",  # ٱ ALEF WASLA -> ا
        "\u0672": "\u0627",  # ٲ ALEF WITH WAVY HAMZA ABOVE -> ا
        "\u0673": "\u0627",  # ٳ ALEF WITH WAVY HAMZA BELOW -> ا
        "\u0675": "\u0627",  # ٵ HIGH HAMZA ALEF -> ا
    }
)

_YA_TABLE = str.maketrans(
    {
        "\u0649": "\u064a",  # ى ALEF MAKSURA -> ي
        "\u06cc": "\u064a",  # ی FARSI YEH -> ي
        "\u06cd": "\u064a",  # ۍ YEH WITH TAIL -> ي
        "\u06ce": "\u064a",  # ێ YEH WITH SMALL V -> ي
        "\u06d0": "\u064a",  # ې E -> ي
        "\u06d2": "\u064a",  # ے YEH BARREE -> ي
    }
)

_TA_MARBUTA_TABLE = str.maketrans(
    {
        "\u0629": "\u0647",  # ة TEH MARBUTA -> ه
        "\u06c0": "\u0647",  # ۀ HEH WITH YEH ABOVE -> ه
        "\u06c3": "\u0647",  # ۃ TEH MARBUTA GOAL -> ه
        "\u06d5": "\u0647",  # ە AE -> ه
    }
)

_KAF_TABLE = str.maketrans(
    {
        "\u06a9": "\u0643",  # ک KEHEH (Persian/Urdu kaf) -> ك
        "\u06aa": "\u0643",  # ڪ SWASH KAF -> ك
    }
)

_TATWEEL = "\u0640"


def strip_tashkeel(text: str) -> str:
    """Remove Arabic diacritics (harakat, shadda, sukun, tanwin, dagger alef, Quranic marks)."""
    return _TASHKEEL_RE.sub("", text)


def normalize_alef(text: str) -> str:
    """Unify alef variants (أ، إ، آ، ٱ) to bare alef (ا)."""
    return text.translate(_ALEF_TABLE)


def normalize_ya(text: str) -> str:
    """Unify alif maqsura (ى) and Persian/Urdu yeh variants (ی) to Arabic ya (ي)."""
    return text.translate(_YA_TABLE)


def normalize_ta_marbuta(text: str) -> str:
    """Unify ta marbuta (ة) variants to ha (ه)."""
    return text.translate(_TA_MARBUTA_TABLE)


def strip_tatweel(text: str) -> str:
    """Remove Arabic tatweel / kashida elongation characters (ـ)."""
    return text.replace(_TATWEEL, "")


def normalize_whitespace(text: str) -> str:
    """Collapse any Unicode whitespace sequence to a single ASCII space and strip outer spaces."""
    return " ".join(text.split())


def strip_punctuation(text: str) -> str:
    """Replace Arabic and Latin punctuation with spaces and normalize whitespace."""
    cleaned = _FORMAT_MARKS_RE.sub("", text)
    chars = [" " if unicodedata.category(ch).startswith("P") else ch for ch in cleaned]
    return normalize_whitespace("".join(chars))


def normalize_for_matching(text: str) -> str:
    """Produce a deterministic normalized matching key from Arabic or Latin text.

    Applies Unicode NFKC (to fold Arabic presentation forms), removes invisible directional marks,
    tatweel, tashkeel, and punctuation, unifies alef/ya/ta-marbuta/kaf variants, casefolds Latin
    letters, and collapses whitespace.
    """
    normalized = unicodedata.normalize("NFKC", text)
    normalized = _FORMAT_MARKS_RE.sub("", normalized)
    normalized = strip_tatweel(normalized)
    normalized = strip_tashkeel(normalized)
    normalized = normalize_alef(normalized)
    normalized = normalize_ya(normalized)
    normalized = normalize_ta_marbuta(normalized)
    normalized = normalized.translate(_KAF_TABLE)
    normalized = strip_punctuation(normalized)
    return normalized.casefold()


def tokenize_for_matching(text: str) -> tuple[str, ...]:
    """Return normalized whitespace-delimited tokens for deterministic matching."""
    normalized = normalize_for_matching(text)
    return tuple(normalized.split()) if normalized else ()


def names_match_normalized(left: str, right: str) -> bool:
    """Return True when two non-empty names normalize to the exact same matching key."""
    left_key = normalize_for_matching(left)
    right_key = normalize_for_matching(right)
    return bool(left_key) and left_key == right_key
