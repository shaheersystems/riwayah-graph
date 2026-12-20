"""CLI entrypoint for the riwayah-graph ingestion pipeline."""

from __future__ import annotations

import argparse
from collections.abc import Sequence

__version__ = "0.1.0"


def build_parser() -> argparse.ArgumentParser:
    """Create the top-level CLI argument parser."""
    parser = argparse.ArgumentParser(
        prog="riwayah-ingest",
        description=(
            "Offline ingestion, validation, chain extraction, and identity resolution CLI "
            "for riwayah-graph. Subcommands are added in Phase 2 (issues #4-#7)."
        ),
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"%(prog)s {__version__}",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Run the riwayah-ingest CLI and return a process exit code."""
    parser = build_parser()
    parser.parse_args(argv)
    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
