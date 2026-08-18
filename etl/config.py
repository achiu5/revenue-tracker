"""Configuration for the revenue incident ETL."""

from pathlib import Path

SOURCE_YEAR = 2026

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = PROJECT_ROOT / "data" / "raw"
MONTHLY_DIR = RAW_DIR / "monthly"
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"

# Flat, one-incident-type-per-file exports.
HOT_TICKETS_FILE = RAW_DIR / "hot_tickets.csv"
MISSED_PARKING_FILE = RAW_DIR / "missed_parking.csv"

REVENUE_INCIDENTS_CSV = PROCESSED_DIR / "revenue_incidents.csv"
REVENUE_INCIDENTS_JSON = PROCESSED_DIR / "revenue_incidents.json"
DATA_QUALITY_CSV = PROCESSED_DIR / "data_quality_issues.csv"


#: Periods still being actively worked, named as they appear in the file name
#: (e.g. {"08 AUGUST"}).
#:
#: A monthly workbook is normally a month-end close-out: whatever is still on
#: the outstanding list when the month is ruled off was never matched and is
#: booked as realized loss. That is wrong for a month still in progress, where
#: the cases are genuinely open and workable. List such a period here and its
#: outstanding rows stay "Unresolved" instead of being written off. Remove it
#: once the month closes.
OPEN_PERIODS: set[str] = set()


def monthly_files() -> list[Path]:
    """
    Every monthly workbook export, discovered rather than enumerated.

    New months are picked up by dropping the CSV into ``data/raw/monthly``;
    the file name carries the period and the found/not-found disposition, so
    no configuration change is needed per month.
    """
    if not MONTHLY_DIR.exists():
        return []
    return sorted(p for p in MONTHLY_DIR.glob("*.csv") if not p.name.startswith("."))
