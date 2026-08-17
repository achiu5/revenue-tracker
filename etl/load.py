"""Load processed revenue incidents to disk."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pandas as pd


def json_safe(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if pd.isna(value):
        return None
    return value


def write_outputs(
    incidents: pd.DataFrame,
    quality_issues: pd.DataFrame,
    incidents_csv: Path,
    incidents_json: Path,
    quality_csv: Path,
) -> None:
    incidents_csv.parent.mkdir(parents=True, exist_ok=True)
    incidents.to_csv(incidents_csv, index=False)
    records = [
        {key: json_safe(value) for key, value in record.items()}
        for record in incidents.to_dict(orient="records")
    ]
    incidents_json.write_text(
        json.dumps(records, indent=2, allow_nan=False),
        encoding="utf-8",
    )
    quality_issues.to_csv(quality_csv, index=False)
