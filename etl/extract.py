"""Extract raw revenue incident CSVs."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from .monthly import read_monthly_workbooks, normalize_header


def read_csv_source(path: Path) -> pd.DataFrame:
    """
    Read a CSV as strings so identifiers such as folios keep their shape.

    Headers are normalized on the way in so the flat exports and the monthly
    workbooks share one column vocabulary; concatenating them otherwise
    produces a frame with both "Date" and "date" and the transform silently
    reads the wrong one.
    """
    frame = pd.read_csv(path, dtype=str, keep_default_na=False)
    frame.columns = [normalize_header(c) for c in frame.columns]
    return frame


def _concat(frames: list[pd.DataFrame]) -> pd.DataFrame:
    """Union frames with differing columns, filling absent ones with blanks."""
    frames = [f for f in frames if not f.empty]
    if not frames:
        return pd.DataFrame()
    return pd.concat(frames, ignore_index=True, sort=False).fillna("")


def extract_sources(
    hot_tickets_path: Path,
    missed_parking_path: Path,
    monthly_paths: list[Path] | None = None,
    open_periods: set[str] | None = None,
) -> dict[str, pd.DataFrame]:
    """
    Read every raw source into two frames, one per incident type.

    Two very different layouts feed in here:

    * the flat per-type CSVs (``hot_tickets.csv``, ``missed_parking.csv``),
      which carry their own ``Status`` column; and
    * the monthly workbook exports, which hold both incident types side by
      side in one sheet and take their status from the file name.

    Both are normalized to the same column vocabulary by the time they are
    returned, so the transform sees one shape per incident type. Rows from the
    monthly exports additionally carry ``_source_file``, ``_source_row``,
    ``_sheet_disposition`` and ``_period`` for provenance.
    """
    flat_hot = read_csv_source(hot_tickets_path).assign(
        _source_file=hot_tickets_path.name
    )
    flat_missed = read_csv_source(missed_parking_path).assign(
        _source_file=missed_parking_path.name
    )

    monthly = read_monthly_workbooks(list(monthly_paths or []), open_periods)

    return {
        "hot_tickets": _concat([flat_hot, *monthly["hot_tickets"]]),
        "missed_parking": _concat([flat_missed, *monthly["missed_parking"]]),
    }
