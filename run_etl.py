"""Regenerate the processed revenue incident dataset from raw CSV sources."""

from etl.config import (
    DATA_QUALITY_CSV,
    HOT_TICKETS_FILE,
    MISSED_PARKING_FILE,
    REVENUE_INCIDENTS_CSV,
    REVENUE_INCIDENTS_JSON,
    SOURCE_YEAR,
)
from etl.extract import extract_sources
from etl.load import write_outputs
from etl.transform import transform_sources
from etl.validate import validate_incidents


def main() -> None:
    sources = extract_sources(HOT_TICKETS_FILE, MISSED_PARKING_FILE)
    incidents, quality_issues = transform_sources(sources, SOURCE_YEAR)
    validate_incidents(incidents)
    write_outputs(
        incidents,
        quality_issues,
        REVENUE_INCIDENTS_CSV,
        REVENUE_INCIDENTS_JSON,
        DATA_QUALITY_CSV,
    )
    print(f"Wrote {len(incidents)} incidents to {REVENUE_INCIDENTS_CSV}")
    print(f"Wrote {len(quality_issues)} quality issues to {DATA_QUALITY_CSV}")


if __name__ == "__main__":
    main()

