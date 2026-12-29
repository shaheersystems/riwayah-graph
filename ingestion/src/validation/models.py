"""Common internal ingestion format emitted by every source adapter.

Models are strict about types and vocabulary, because a violation there is an adapter bug. Defects
in the source data itself (blank identifiers, empty text, bad positions) are representable on
purpose: adapters pass on what the source supplied and ``validation.validator`` reports it.

Identifiers are always strings, exactly as the source spells them. Strict mode rejects numbers so
that an adapter has to decide how to render values such as chapter ``35.2``.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

NonBlankStr = Annotated[str, StringConstraints(pattern=r"\S")]
Confidence = Annotated[float, Field(ge=0, le=1)]
AliasType = Literal["kunya", "nasab", "laqab", "ism", "variant"]


class ExtractionMethod(StrEnum):
    """How a chain was obtained. Neither value implies scholarly verification."""

    STRUCTURED_SOURCE_FIELD = "structured_source_field"
    EXPERIMENTAL_TEXT_PARSER = "experimental_text_parser"


class IngestionModel(BaseModel):
    model_config = ConfigDict(strict=True, frozen=True, extra="forbid")


class IngestedSource(IngestionModel):
    """Dataset-level provenance shared by every record in an ``IngestedDataset``."""

    name: NonBlankStr
    imported_at: AwareDatetime
    source_url: str | None = None
    version: str | None = None
    checksum: str | None = None
    license: str | None = None
    attribution: str | None = None
    import_metadata: dict[str, Any] = Field(default_factory=dict)


class IngestedBook(IngestionModel):
    source_book_id: str | None
    name: NonBlankStr
    slug: NonBlankStr
    arabic_name: str | None = None
    collection_metadata: dict[str, Any] = Field(default_factory=dict)


class IngestedChapter(IngestionModel):
    source_book_id: str | None
    source_chapter_id: str | None
    chapter_number: str | None = None
    title: str | None = None
    arabic_title: str | None = None


class IngestedNarratorAlias(IngestionModel):
    alias: NonBlankStr
    alias_type: AliasType


class IngestedNarrator(IngestionModel):
    """A narrator record from the source's own catalogue, not a resolved identity.

    Leave placeholder entries such as "unidentified narrator" out of the catalogue: they do not
    denote one historical person.
    """

    source_narrator_id: str | None
    canonical_name: NonBlankStr
    arabic_name: str | None = None
    normalized_arabic_name: str | None = None
    """Derived for matching only; never a replacement for ``arabic_name``."""
    kunya: str | None = None
    nasab: str | None = None
    laqab: str | None = None
    birth_year: int | None = None
    """Hijri year (AH)."""
    death_year: int | None = None
    """Hijri year (AH)."""
    biography: str | None = None
    aliases: list[IngestedNarratorAlias] = Field(default_factory=list)


class IngestedChainNarrator(IngestionModel):
    """One narrator mention, with its name spelled as in the source."""

    position: int
    """0 is the mention nearest the compiler; each next position is the previous one's teacher."""
    original_name: str | None = None
    original_name_arabic: str | None = None
    source_narrator_id: str | None = None
    """The source's own link into its narrator catalogue, or None when it makes no claim."""
    transmission_term: str | None = None
    extraction_confidence: Confidence | None = None


class IngestedChain(IngestionModel):
    source_chain_id: str | None
    """The source's identifier, or the chain's ordinal within its hadith when it has none."""
    extraction_method: ExtractionMethod
    narrators: list[IngestedChainNarrator]
    original_chain_text: str | None = None
    extraction_confidence: Confidence | None = None
    verification_status: Literal["unverified", "unresolved"] = "unverified"
    """Ingestion can never mark a chain verified."""


class IngestedTranslation(IngestionModel):
    language: NonBlankStr
    translated_text: str
    translator: str | None = None
    narrator_text: str | None = None
    source_reference: str | None = None


class IngestedHadith(IngestionModel):
    """A hadith with its source text verbatim. Derived values belong in ``source_metadata``."""

    source_book_id: str | None
    source_hadith_id: str | None
    source_chapter_id: str | None = None
    arabic_text: str | None
    original_english_text: str | None = None
    source_url: str | None = None
    citation: str | None = None
    source_metadata: dict[str, Any] = Field(default_factory=dict)
    translations: list[IngestedTranslation] = Field(default_factory=list)
    chains: list[IngestedChain] = Field(default_factory=list)


class IngestedDataset(IngestionModel):
    """The unit an adapter emits and the validator checks. May cover a whole source or one book."""

    source: IngestedSource
    books: list[IngestedBook] = Field(default_factory=list)
    chapters: list[IngestedChapter] = Field(default_factory=list)
    narrators: list[IngestedNarrator] = Field(default_factory=list)
    hadiths: list[IngestedHadith] = Field(default_factory=list)
