"""Validation helpers for processed revenue incidents."""

from __future__ import annotations

import pandas as pd

from .transform import CANONICAL_COLUMNS

#: Incidents must fall inside a plausible operating window. This exists because
#: a pandas upgrade once silently reinterpreted every bare "6-Jun" as year 1:
#: nothing raised, every row still parsed, and open-case aging became a
#: six-figure day count. A parse that lands outside this window is a bug in the
#: parser, not unusual data, so the run fails loudly instead of publishing it.
MIN_YEAR = 2000
MAX_YEAR = 2100

#: The vocabularies the dashboard's TypeScript contract is written against.
#: Emitting a value outside these silently breaks the UI's status mapping.
VALID_OPERATIONAL = {"Unresolved", "Found", "Gone", "Unknown"}
VALID_CHARGE = {"Charged", "Not Charged", "No Charge Due", "Unknown"}


def validate_incidents(df: pd.DataFrame) -> None:
    missing = [col for col in CANONICAL_COLUMNS if col not in df.columns]
    if missing:
        raise ValueError(f"Processed incidents are missing columns: {', '.join(missing)}")
    if df["incident_id"].isna().any():
        raise ValueError("Every processed incident must have an incident_id")
    if df["incident_id"].duplicated().any():
        dupes = df.loc[df["incident_id"].duplicated(), "incident_id"].tolist()
        raise ValueError(f"Duplicate incident_id values: {', '.join(dupes)}")

    dated = df["date"].dropna()
    if not dated.empty:
        years = pd.to_datetime(dated, errors="coerce").dt.year
        out_of_range = dated[(years < MIN_YEAR) | (years > MAX_YEAR) | years.isna()]
        if not out_of_range.empty:
            sample = ", ".join(out_of_range.astype(str).head(5))
            raise ValueError(
                f"{len(out_of_range)} incident date(s) fall outside {MIN_YEAR}-{MAX_YEAR}, "
                f"which means the date parser failed rather than the data being odd: {sample}"
            )

    bad_operational = set(df["operational_status"].dropna().unique()) - VALID_OPERATIONAL
    if bad_operational:
        raise ValueError(f"Unknown operational_status value(s): {', '.join(sorted(bad_operational))}")

    bad_charge = set(df["charge_status"].dropna().unique()) - VALID_CHARGE
    if bad_charge:
        raise ValueError(f"Unknown charge_status value(s): {', '.join(sorted(bad_charge))}")

    # Every dollar sits in exactly one bucket. Two of them being non-zero would
    # let the same dollar be reported as recovered and at risk at the same time.
    buckets = ["recovered_amount", "outstanding_loss", "lost_revenue"]
    populated = sum((df[col].fillna(0) > 0).astype(int) for col in buckets)
    if (populated > 1).any():
        offenders = df.loc[populated > 1, "incident_id"].head(3).tolist()
        raise ValueError(
            f"{int((populated > 1).sum())} incident(s) report revenue in more than one of "
            f"{buckets}: {offenders}"
        )

    # A "Gone" incident is realized loss, never still-collectible exposure.
    stranded = df[(df["operational_status"] == "Gone") & (df["outstanding_loss"].fillna(0) > 0)]
    if not stranded.empty:
        raise ValueError(
            f"{len(stranded)} 'Gone' incident(s) still carry outstanding_loss; they belong "
            f"in lost_revenue, e.g. {stranded['incident_id'].iloc[0]}"
        )

    # Whatever was booked must equal the amount at stake, or the ledger stops
    # adding up to the total exposure.
    booked = (
        df["recovered_amount"].fillna(0)
        + df["outstanding_loss"].fillna(0)
        + df["lost_revenue"].fillna(0)
    )
    total = df["total_amount"].fillna(0)
    # "No charge due" is legitimately zero on both sides against a nonzero total.
    checkable = df["charge_status"] != "No Charge Due"
    mismatch = df[checkable & ((booked - total).abs() > 0.01) & df["total_amount"].notna()]
    if not mismatch.empty:
        sample = mismatch["incident_id"].head(3).tolist()
        raise ValueError(
            f"{len(mismatch)} incident(s) where recovered + outstanding + lost "
            f"!= total_amount: {sample}"
        )
