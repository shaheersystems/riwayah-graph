"""Smoke tests verifying the ingestion package layout and CLI scaffold."""

from __future__ import annotations

import importlib

import pytest
from pydantic import BaseModel, ValidationError

from cli.main import __version__, build_parser

SUBPACKAGES = [
    "adapters",
    "parsing",
    "normalization",
    "identity_resolution",
    "validation",
    "importers",
    "cli",
]


class _SmokeRecord(BaseModel):
    source_id: str
    position: int


def test_subpackages_import_cleanly() -> None:
    for name in SUBPACKAGES:
        module = importlib.import_module(name)
        assert hasattr(module, "__all__")


def test_pydantic_v2_validation_works() -> None:
    record = _SmokeRecord(source_id="src-1", position=0)
    assert record.source_id == "src-1"

    with pytest.raises(ValidationError):
        _SmokeRecord(source_id="src-1", position="not-an-int")  # type: ignore[arg-type]


def test_cli_parser_reports_version(capsys: pytest.CaptureFixture[str]) -> None:
    parser = build_parser()
    with pytest.raises(SystemExit) as exc_info:
        parser.parse_args(["--version"])
    assert exc_info.value.code == 0
    captured = capsys.readouterr()
    assert __version__ in captured.out
