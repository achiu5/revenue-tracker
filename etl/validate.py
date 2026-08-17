"""Validation helpers for processed revenue incidents."""

from __future__ import annotations

import pandas as pd

from .transform import CANONICAL_COLUMNS


def validate_incidents(df: pd.DataFrame) -> None:
    missing = [col for col in CANONICAL_COLUMNS if col not in df.columns]
    if missing:
        raise ValueError(f"Processed incidents are missing columns: {', '.join(missing)}")
    if df["incident_id"].isna().any():
        raise ValueError("Every processed incident must have an incident_id")
    if df["incident_id"].duplicated().any():
        dupes = df.loc[df["incident_id"].duplicated(), "incident_id"].tolist()
        raise ValueError(f"Duplicate incident_id values: {', '.join(dupes)}")

