"""Transform raw valet CSV rows into the canonical revenue incident dataset."""

from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha1
import re
from typing import Any

import pandas as pd

CANONICAL_COLUMNS = [
    "incident_id",
    "incident_type",
    "date",
    "name",
    "ticket_number",
    "fosse_reservation_name",
    "folio",
    "rate",
    "tax",
    "total_amount",
    "operational_status",
    "charge_status",
    "recovered_amount",
    "outstanding_loss",
    "source_file",
]


@dataclass
class Issue:
    source_file: str
    source_row: int
    incident_id: str | None
    field: str
    issue: str
    value: Any

    def as_dict(self) -> dict[str, Any]:
        return {
            "source_file": self.source_file,
            "source_row": self.source_row,
            "incident_id": self.incident_id,
            "field": self.field,
            "issue": self.issue,
            "value": self.value,
        }


def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [re.sub(r"\s+", " ", str(c)).strip().lower() for c in df.columns]
    return df


def clean_text(value: Any) -> str | None:
    if value is None or pd.isna(value):
        return None
    text = re.sub(r"\s+", " ", str(value)).strip()
    if not text:
        return None
    if text.lower() in {"n/a", "na", "none", "null", "-", "--", "---"}:
        return None
    return text


def clean_identifier(value: Any) -> str | None:
    text = clean_text(value)
    if text is None:
        return None
    if re.fullmatch(r"\d+\.0+", text):
        return text.split(".", 1)[0]
    return text


def clean_money(value: Any) -> float | None:
    text = clean_text(value)
    if text is None:
        return None
    negative = text.startswith("(") and text.endswith(")")
    text = text.strip("()")
    text = re.sub(r"[$,\s]", "", text)
    if text.startswith("-"):
        negative = True
        text = text[1:]
    try:
        amount = float(text)
    except ValueError:
        return None
    return round(-amount if negative else amount, 2)


def first_present(row: pd.Series, *names: str) -> Any:
    for name in names:
        value = row.get(name)
        if clean_text(value) is not None:
            return value
    return None


def parse_date(value: Any, source_year: int) -> str | None:
    text = clean_text(value)
    if text is None:
        return None

    parsed = pd.to_datetime(text, errors="coerce")
    if pd.isna(parsed):
        month_day = re.fullmatch(r"(\d{1,2})[-\s]*([A-Za-z]{3,9})", text)
        if month_day:
            parsed = pd.to_datetime(
                f"{month_day.group(1)} {month_day.group(2)} {source_year}",
                errors="coerce",
            )
    elif parsed.year == 1900 and not re.search(r"\b\d{2,4}\b", text):
        parsed = parsed.replace(year=source_year)

    if pd.isna(parsed):
        return None
    return parsed.strftime("%Y-%m-%d")


def normalize_yes_no(value: Any) -> str | None:
    text = clean_text(value)
    if text is None:
        return None
    key = text.lower()
    if key in {"y", "yes", "true", "1", "charged", "posted", "complete", "completed"}:
        return "Yes"
    if key in {"n", "no", "false", "0", "not charged", "pending", "open"}:
        return "No"
    return None


def normalize_hot_status(value: Any) -> str:
    text = clean_text(value)
    if text is None:
        return "Unknown"
    key = text.lower()
    if key in {"unresolved", "open", "pending", "investigating", "in progress"}:
        return "Unresolved"
    if key in {"resolved", "found", "located", "closed"}:
        return "Found"
    if key in {"gone", "departed", "left", "written off", "write off"}:
        return "Gone"
    return "Unknown"


def normalize_missed_operational_status(row: pd.Series) -> str:
    status = clean_text(row.get("status"))
    if status:
        key = status.lower()
        if key in {"unresolved", "open", "pending"}:
            return "Unresolved"
        if key in {"resolved", "closed", "found"}:
            return "Found"
        if key in {"gone", "departed", "left"}:
            return "Gone"

    checked_out = normalize_yes_no(first_present(row, "checked out", "c/o?"))
    if checked_out == "Yes":
        return "Gone"
    if checked_out == "No":
        return "Unresolved"
    return "Unknown"


def normalize_charge_status(value: Any) -> str:
    yn = normalize_yes_no(value)
    if yn == "Yes":
        return "Charged"
    if yn == "No":
        return "Not Charged"
    return "Unknown"


def revenue_fields(charge_status: str, total_amount: float | None) -> tuple[float | None, float | None]:
    if total_amount is None:
        return None, None
    if charge_status == "Charged":
        return total_amount, 0.0
    if charge_status == "Not Charged":
        return 0.0, total_amount
    return None, None


def deterministic_id(prefix: str, date: str | None, primary: str | None, fields: list[Any]) -> str:
    if date and primary:
        return f"{prefix}-{date.replace('-', '')}-{primary}"
    stable = "|".join("" if v is None else str(v) for v in fields)
    return f"{prefix}-{sha1(stable.encode('utf-8')).hexdigest()[:10].upper()}"


def empty_to_none(record: dict[str, Any]) -> dict[str, Any]:
    return {k: (None if v == "" else v) for k, v in record.items()}


def transform_sources(
    sources: dict[str, pd.DataFrame],
    source_year: int,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    issues: list[Issue] = []
    records: list[dict[str, Any]] = []

    hot = normalize_columns(sources["hot_tickets"]).replace(r"^\s*$", pd.NA, regex=True).dropna(how="all")
    missed = normalize_columns(sources["missed_parking"]).replace(r"^\s*$", pd.NA, regex=True).dropna(how="all")

    for source_row, row in hot.iterrows():
        date = parse_date(row.get("date"), source_year)
        ticket_number = clean_identifier(row.get("ticket"))
        ticket_name = clean_text(row.get("name"))
        fosse_name = clean_text(first_present(row, "fosse name", "fosse res. name"))
        name = fosse_name or ticket_name
        folio = clean_identifier(row.get("folio"))
        rate = clean_money(row.get("rate"))
        tax = clean_money(row.get("tax"))
        total = round(rate + tax, 2) if rate is not None and tax is not None else None
        charge_status = normalize_charge_status(row.get("charged"))
        recovered, outstanding = revenue_fields(charge_status, total)
        incident_id = deterministic_id(
            "HT",
            date,
            ticket_number,
            [date, ticket_number, name, folio, rate, tax, row.get("status")],
        )

        if date is None:
            issues.append(Issue("hot_tickets.csv", source_row + 2, incident_id, "date", "Date could not be parsed", row.get("date")))
        if rate is None:
            issues.append(Issue("hot_tickets.csv", source_row + 2, incident_id, "rate", "Rate is missing or malformed", row.get("rate")))
        if tax is None:
            issues.append(Issue("hot_tickets.csv", source_row + 2, incident_id, "tax", "Tax is missing or malformed", row.get("tax")))
        if not folio:
            issues.append(Issue("hot_tickets.csv", source_row + 2, incident_id, "folio", "Folio is missing", row.get("folio")))
        if charge_status == "Unknown":
            issues.append(Issue("hot_tickets.csv", source_row + 2, incident_id, "charge_status", "Charge status is not explicit in source", row.get("charged")))

        records.append(
            empty_to_none(
                {
                    "incident_id": incident_id,
                    "incident_type": "Hot Ticket",
                    "date": date,
                    "name": name,
                    "ticket_number": ticket_number,
                    "fosse_reservation_name": fosse_name,
                    "folio": folio,
                    "rate": rate,
                    "tax": tax,
                    "total_amount": total,
                    "operational_status": normalize_hot_status(row.get("status")),
                    "charge_status": charge_status,
                    "recovered_amount": recovered,
                    "outstanding_loss": outstanding,
                    "source_file": "hot_tickets.csv",
                }
            )
        )

    for source_row, row in missed.iterrows():
        date = parse_date(row.get("date"), source_year)
        name = clean_text(row.get("name"))
        folio = clean_identifier(row.get("folio"))
        rate = clean_money(row.get("rate"))
        tax = clean_money(row.get("tax"))
        total = round(rate + tax, 2) if rate is not None and tax is not None else None
        charge_status = normalize_charge_status(row.get("charged"))
        recovered, outstanding = revenue_fields(charge_status, total)
        incident_id = deterministic_id("MP", date, folio, [date, name, folio, rate, tax, row.get("charged")])

        if date is None:
            issues.append(Issue("missed_parking.csv", source_row + 2, incident_id, "date", "Date could not be parsed", row.get("date")))
        if rate is None:
            issues.append(Issue("missed_parking.csv", source_row + 2, incident_id, "rate", "Rate is missing or malformed", row.get("rate")))
        if tax is None:
            issues.append(Issue("missed_parking.csv", source_row + 2, incident_id, "tax", "Tax is missing or malformed", row.get("tax")))
        if not folio:
            issues.append(Issue("missed_parking.csv", source_row + 2, incident_id, "folio", "Folio is missing", row.get("folio")))
        if charge_status == "Unknown":
            issues.append(Issue("missed_parking.csv", source_row + 2, incident_id, "charge_status", "Charge status is blank or unrecognized", row.get("charged")))

        records.append(
            empty_to_none(
                {
                    "incident_id": incident_id,
                    "incident_type": "Missed Parking",
                    "date": date,
                    "name": name,
                    "ticket_number": None,
                    "fosse_reservation_name": None,
                    "folio": folio,
                    "rate": rate,
                    "tax": tax,
                    "total_amount": total,
                    "operational_status": normalize_missed_operational_status(row),
                    "charge_status": charge_status,
                    "recovered_amount": recovered,
                    "outstanding_loss": outstanding,
                    "source_file": "missed_parking.csv",
                }
            )
        )

    incidents = pd.DataFrame(records, columns=CANONICAL_COLUMNS)
    before = len(incidents)
    incidents = incidents.drop_duplicates(subset=["incident_id"], keep="first")
    if len(incidents) < before:
        duplicated = before - len(incidents)
        issues.append(Issue("combined", 0, None, "incident_id", f"Removed {duplicated} duplicate record(s)", None))

    incidents = incidents.sort_values(
        by=["date", "incident_id"],
        ascending=[False, True],
        na_position="last",
    ).reset_index(drop=True)
    quality = pd.DataFrame([issue.as_dict() for issue in issues])
    return incidents, quality
