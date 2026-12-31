"""Source dataset adapters for converting external Hadith formats."""

from adapters.base import (
    AdapterResult,
    AdapterWarning,
    SourceAdapter,
    compute_file_sha256,
    read_json_file,
    slugify_ascii,
    stringify_source_id,
)
from adapters.hadith_json import HadithJsonAdapter
from adapters.ifta_sunnah import (
    PLACEHOLDER_NARRATOR_IDS,
    IftaSunnahAdapter,
    parse_unambiguous_hijri_year,
)

__all__ = [
    "AdapterResult",
    "AdapterWarning",
    "HadithJsonAdapter",
    "IftaSunnahAdapter",
    "PLACEHOLDER_NARRATOR_IDS",
    "SourceAdapter",
    "compute_file_sha256",
    "parse_unambiguous_hijri_year",
    "read_json_file",
    "slugify_ascii",
    "stringify_source_id",
]
