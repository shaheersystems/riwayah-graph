"""Non-destructive Arabic text normalization helpers."""

from normalization.arabic import (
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

__all__ = [
    "names_match_normalized",
    "normalize_alef",
    "normalize_for_matching",
    "normalize_ta_marbuta",
    "normalize_whitespace",
    "normalize_ya",
    "strip_punctuation",
    "strip_tashkeel",
    "strip_tatweel",
    "tokenize_for_matching",
]
