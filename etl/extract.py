"""Extract raw revenue incident CSVs."""

from __future__ import annotations

from pathlib import Path

import pandas as pd


def read_csv_source(path: Path) -> pd.DataFrame:
    """Read a CSV as strings so identifiers such as folios keep their shape."""
    return pd.read_csv(path, dtype=str, keep_default_na=False)


def extract_sources(hot_tickets_path: Path, missed_parking_path: Path) -> dict[str, pd.DataFrame]:
    return {
        "hot_tickets": read_csv_source(hot_tickets_path),
        "missed_parking": read_csv_source(missed_parking_path),
    }

