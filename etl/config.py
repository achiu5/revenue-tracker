"""Configuration for the revenue incident ETL."""

from pathlib import Path

SOURCE_YEAR = 2026

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = PROJECT_ROOT / "data" / "raw"
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"

HOT_TICKETS_FILE = RAW_DIR / "hot_tickets.csv"
MISSED_PARKING_FILE = RAW_DIR / "missed_parking.csv"

REVENUE_INCIDENTS_CSV = PROCESSED_DIR / "revenue_incidents.csv"
REVENUE_INCIDENTS_JSON = PROCESSED_DIR / "revenue_incidents.json"
DATA_QUALITY_CSV = PROCESSED_DIR / "data_quality_issues.csv"

