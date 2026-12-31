"""Common source adapter base class, warning models, and deterministic helpers."""

from __future__ import annotations

import hashlib
import json
import re
from abc import ABC, abstractmethod
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from validation.models import IngestedDataset, IngestedHadith

_SLUG_UNSAFE_RE = re.compile(r"[^a-z0-9]+")


class AdapterWarning(BaseModel):
    """Non-fatal issue detected while reading or converting a source file."""

    model_config = ConfigDict(frozen=True)

    source: str
    code: str
    location: str
    message: str
    record_id: str | None = None


class AdapterResult(BaseModel):
    """Output emitted by a ``SourceAdapter``: common dataset plus any ingestion warnings."""

    model_config = ConfigDict(frozen=True)

    dataset: IngestedDataset
    warnings: list[AdapterWarning] = Field(default_factory=list)
    skipped_records: int = 0


class SourceAdapter(ABC):
    """Base contract for converting an external Hadith source into ``IngestedDataset``."""

    source_name: str

    @abstractmethod
    def load(self) -> AdapterResult:
        """Parse the configured source files into a common ``IngestedDataset`` and warnings."""

    def iter_hadiths(self) -> Iterator[IngestedHadith]:
        """Yield validated ``IngestedHadith`` records produced by ``load()``."""
        yield from self.load().dataset.hadiths


def compute_file_sha256(path: Path) -> str:
    """Return the lowercase hex SHA-256 digest of ``path``."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_json_file(path: Path) -> Any:
    """Read and parse a UTF-8 JSON file."""
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def stringify_source_id(value: Any) -> str | None:
    """Render a source scalar identifier as a string without dropping zero or decimal values.

    Rejects booleans and container types (returning ``None``) so callers can warn on bad types.
    """
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)):
        return str(value)
    return None


def slugify_ascii(value: str | None, fallback: str) -> str:
    """Build a deterministic lowercase ASCII slug, falling back when input has no ASCII letters."""
    if value:
        slug = _SLUG_UNSAFE_RE.sub("-", value.lower()).strip("-")
        if slug:
            return slug
    fallback_slug = _SLUG_UNSAFE_RE.sub("-", fallback.lower()).strip("-")
    return fallback_slug or "book"


def utc_now() -> datetime:
    """Return a timezone-aware UTC timestamp."""
    return datetime.now(tz=UTC)
