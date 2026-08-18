"""Transform raw valet CSV rows into the canonical revenue incident dataset."""

from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha1
import re
from typing import Any

import pandas as pd

from .config import MONTHLY_DIR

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
    "lost_revenue",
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
    if text.lower() in {"n/a", "na", "none", "null", "-", "--", "---", "?", "??", "tbd", "unknown"}:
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


#: "6-Jun", "6 Jun", "6/Jun" — a day and a month name, with no year.
DAY_MONTH = re.compile(r"(\d{1,2})[-/\s]*([A-Za-z]{3,9})\.?")
#: "Jun-6", "June 6" — the same thing written the other way round.
MONTH_DAY = re.compile(r"([A-Za-z]{3,9})\.?[-/\s]*(\d{1,2})")
#: An explicit four-digit year anywhere in the string.
EXPLICIT_YEAR = re.compile(r"(?<!\d)\d{4}(?!\d)")
#: A fully numeric date with a two-digit year, e.g. "8/8/26".
NUMERIC_SHORT_YEAR = re.compile(r"^\d{1,2}[/-]\d{1,2}[/-]\d{2}$")


def _has_explicit_year(text: str) -> bool:
    return bool(EXPLICIT_YEAR.search(text) or NUMERIC_SHORT_YEAR.match(text))


def parse_date(value: Any, source_year: int) -> str | None:
    """
    Parse a date cell to ISO ``YYYY-MM-DD``.

    The sheets mix "6/4/2026" with bare day-month values like "6-Jun" and
    "10-Jul", and the great majority are the bare form. Those carry no year, so
    the reporting year has to be supplied.

    That is done explicitly here rather than by leaning on whatever year the
    datetime library falls back to. pandas 2 filled in 1900 and pandas 3 fills
    in year 1, so a version bump silently moved every bare date two millennia
    into the past — dates still parsed, nothing raised, and open-case aging
    quietly became six-figure day counts. Any result outside a plausible
    operating window is therefore treated as "no year was given" and rebuilt
    against ``source_year``.
    """
    text = clean_text(value)
    if text is None:
        return None

    if not _has_explicit_year(text):
        match = DAY_MONTH.fullmatch(text) or MONTH_DAY.fullmatch(text)
        if match:
            day, month = match.groups()
            if month.isdigit():  # MONTH_DAY matched, so groups are (month, day)
                day, month = month, day
            parsed = pd.to_datetime(f"{day} {month} {source_year}", errors="coerce")
            if not pd.isna(parsed):
                return parsed.strftime("%Y-%m-%d")

    parsed = pd.to_datetime(text, errors="coerce")
    if pd.isna(parsed):
        return None

    # A year the library invented, not one the sheet supplied.
    if not _has_explicit_year(text) and not (1970 <= parsed.year <= 2100):
        try:
            parsed = parsed.replace(year=source_year)
        except ValueError:  # 29 Feb into a non-leap year
            return None

    if not (1970 <= parsed.year <= 2100):
        return None

    return parsed.strftime("%Y-%m-%d")


#: "06 JUNE" -> month number, for dating rows whose own date cell is blank.
PERIOD_MONTH = re.compile(r"^\s*(\d{1,2})\b")


def period_end_date(period: Any, source_year: int) -> str | None:
    """
    Last day of a reporting period, e.g. "06 JUNE" -> 2026-06-30.

    Used as a fallback for rows whose date cell is empty. Without it those rows
    are dated `None`, which drops them out of every date-scoped view: they are
    not open (they are Gone) and they cannot be reported as closed either, so
    their dollars go missing from the dashboard entirely. Anchoring them to the
    end of the month they were reported in keeps the money visible and is a
    fact the file name actually tells us. Always flagged as inferred.
    """
    text = clean_text(period)
    if text is None:
        return None
    match = PERIOD_MONTH.match(text)
    if not match:
        return None
    month = int(match.group(1))
    if not 1 <= month <= 12:
        return None
    return (
        pd.Timestamp(year=source_year, month=month, day=1) + pd.offsets.MonthEnd(1)
    ).strftime("%Y-%m-%d")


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


def normalize_hot_charge_status(value: Any) -> str:
    operational_status = normalize_hot_status(value)
    if operational_status == "Found":
        return "Charged"
    if operational_status in {"Gone", "Unresolved"}:
        return "Not Charged"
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


#: Charge outcomes the sheets express in the CHARGED column. "Park package"
#: is its own outcome: parking was bundled into the room rate, so nothing was
#: ever owed. Folding it into "Not Charged" would book phantom revenue loss,
#: and folding it into "Charged" would overstate recovery.
PARK_PACKAGE_TOKENS = {"park package", "parking package", "package", "pkg"}


def normalize_charge_cell(value: Any) -> str | None:
    """Read one CHARGED cell. Returns None when the cell says nothing."""
    text = clean_text(value)
    if text is None:
        return None
    if text.lower() in PARK_PACKAGE_TOKENS:
        return "No Charge Due"
    yn = normalize_yes_no(value)
    if yn == "Yes":
        return "Charged"
    if yn == "No":
        return "Not Charged"
    return None


#: How far through the workflow each state is. When the same ticket surfaces on
#: several sheets, the most advanced state wins.
STATUS_PRECEDENCE = {"Found": 3, "Gone": 2, "Unresolved": 1, "Unknown": 0}


def disposition_statuses(disposition: str | None) -> tuple[str, str] | None:
    """
    Translate a sheet-level disposition into (operational, charge) status.

    The monthly exports encode the outcome in the file name — a "(Completed)"
    sheet lists incidents that were found and charged, any other sheet lists
    what is still outstanding. Their per-row CHARGED cells are only patchily
    filled, so the file name is authoritative and disagreements are flagged
    rather than reconciled.
    """
    if disposition == "completed":
        return "Found", "Charged"
    if disposition == "outstanding_open":
        # The month is still being worked, so these are live cases.
        return "Unresolved", "Not Charged"
    if disposition == "outstanding":
        # Terminal, not still-workable. These monthly workbooks are month-end
        # close-outs: anything still sitting on the list when the month was
        # ruled off was never matched to a reservation and never will be, so
        # the car is gone and the revenue is realized loss. Treating them as
        # open would park thousands of dollars in "currently recoverable"
        # forever and make the backlog look actionable when it is not.
        return "Gone", "Not Charged"
    return None


def stay_nights(value: Any) -> int:
    """
    Read the "# OF NIGHTS" column, for reporting only.

    This is deliberately *not* used as a billing multiplier. The monthly sheets
    carry their own control totals in the footer, and those totals bill exactly
    one night per listed row: July's hot-ticket balance of $2,466.20 is 38 rows
    x $64.90 to the cent, including the row marked 2 nights. Scaling by this
    column would overstate that month by a night. The count is surfaced as a
    data-quality note instead, so a human can decide whether the extra night
    was ever billed.
    """
    text = clean_text(value)
    if text is None:
        return 1
    try:
        return max(1, int(float(text)))
    except ValueError:
        return 1


def normalize_charge_status(value: Any) -> str:
    yn = normalize_yes_no(value)
    if yn == "Yes":
        return "Charged"
    if yn == "No":
        return "Not Charged"
    return "Unknown"


def revenue_fields(
    charge_status: str,
    operational_status: str,
    total_amount: float | None,
) -> tuple[float | None, float | None, float | None]:
    """
    Split an incident's amount across the ledger: (recovered, outstanding, lost).

    Three buckets rather than two, because "not charged" covers two states with
    opposite meaning to the business:

    * **outstanding** - still open, still collectible; this is the number a
      manager can actually act on.
    * **lost** - the car is gone and the charge was never posted; realized loss,
      already spent, nothing to work.

    Collapsing them would report unrecoverable months as though they were a
    live backlog, and it is also what made the ETL and the dashboard disagree:
    the UI has always treated 'Gone' as written off.
    """
    if total_amount is None:
        return None, None, None
    if charge_status == "Charged":
        return total_amount, 0.0, 0.0
    if charge_status == "No Charge Due":
        # Nothing was owed, so nothing was recovered, at risk, or lost.
        return 0.0, 0.0, 0.0
    if charge_status == "Not Charged":
        if operational_status == "Gone":
            return 0.0, 0.0, total_amount
        return 0.0, total_amount, 0.0
    return None, None, None


def deterministic_id(prefix: str, date: str | None, primary: str | None, fields: list[Any]) -> str:
    if date and primary:
        return f"{prefix}-{date.replace('-', '')}-{primary}"
    stable = "|".join("" if v is None else str(v) for v in fields)
    return f"{prefix}-{sha1(stable.encode('utf-8')).hexdigest()[:10].upper()}"


def provenance(row: pd.Series, fallback_index: Any) -> tuple[str, int]:
    """
    Where a row came from: (file name, 1-based spreadsheet row).

    The monthly extractor stamps both onto every row. Flat exports carry only
    the file name, so the frame index is used, offset by the header line.
    """
    origin = clean_text(row.get("_source_file")) or "unknown.csv"
    stamped = clean_text(row.get("_source_row"))
    if stamped is not None:
        try:
            return origin, int(float(stamped))
        except ValueError:
            pass
    try:
        return origin, int(fallback_index) + 2
    except (TypeError, ValueError):
        return origin, 0


def empty_to_none(record: dict[str, Any]) -> dict[str, Any]:
    return {k: (None if v == "" else v) for k, v in record.items()}


def row_sort_key(record: dict[str, Any]) -> tuple[str, int]:
    return (record.get("date") or "", int(record.get("_source_row", 0)))


def first_non_null(records: list[dict[str, Any]], field: str) -> Any:
    for record in sorted(records, key=row_sort_key, reverse=True):
        value = record.get(field)
        if clean_text(value) is not None:
            return value
    return None


def latest_status(records: list[dict[str, Any]]) -> str:
    return str(first_non_null(records, "operational_status") or "Unknown")


def sum_money(records: list[dict[str, Any]], field: str) -> float | None:
    values = [record.get(field) for record in records if record.get(field) is not None]
    if not values:
        return None
    return round(sum(float(value) for value in values), 2)


def _sum_group(group: list[dict[str, Any]]) -> dict[str, Any]:
    """
    Collapse one ticket's rows *within a single sheet* into one incident.

    The flat exports record a multi-night stay as one row per night, so the
    nightly amounts are summed here. This is only ever applied inside a sheet:
    summing across sheets would multiply a single unpaid ticket by the number
    of monthly reports it happened to appear on.
    """
    group = sorted(group, key=row_sort_key)
    status = latest_status(group)
    rate = sum_money(group, "rate")
    tax = sum_money(group, "tax")
    total = round((rate or 0) + (tax or 0), 2) if rate is not None and tax is not None else None

    # A "no charge due" night makes the whole ticket non-billable.
    charge_statuses = {record.get("charge_status") for record in group}
    if "No Charge Due" in charge_statuses:
        charge_status = "No Charge Due"
    elif status == "Found":
        charge_status = "Charged"
    elif status in {"Gone", "Unresolved"}:
        charge_status = "Not Charged"
    else:
        charge_status = "Unknown"

    recovered, outstanding, lost = revenue_fields(charge_status, status, total)
    ticket = group[0].get("ticket_number")
    date = group[0].get("date")

    return empty_to_none(
        {
            "incident_id": deterministic_id(
                "HT",
                date,
                ticket,
                [date, ticket, first_non_null(group, "name"), first_non_null(group, "folio")],
            ),
            "incident_type": "Hot Ticket",
            "date": date,
            "name": first_non_null(group, "fosse_reservation_name") or first_non_null(group, "name"),
            "ticket_number": ticket,
            "fosse_reservation_name": first_non_null(group, "fosse_reservation_name"),
            "folio": first_non_null(group, "folio"),
            "rate": rate,
            "tax": tax,
            "total_amount": total,
            "operational_status": status,
            "charge_status": charge_status,
            "recovered_amount": recovered,
            "outstanding_loss": outstanding,
            "lost_revenue": lost,
            "source_file": group[0].get("source_file"),
            "_source_row": group[0].get("_source_row"),
            "_nights": len(group),
        }
    )


def _merge_across_sheets(
    candidates: list[dict[str, Any]],
    issues: list[Issue],
) -> dict[str, Any]:
    """
    Reconcile one ticket that appears on more than one sheet.

    A hot ticket rolls forward: it shows up on each month's outstanding list
    until someone matches it, then appears again on a Completed sheet. Those
    are the *same* incident, so exactly one record survives — the one furthest
    through the workflow (Found beats Gone beats Unresolved). Adding them up
    would book the same unpaid ticket several times over, which is precisely
    the double-count these monthly reports are meant to expose.
    """
    if len(candidates) == 1:
        return candidates[0]

    winner = max(
        candidates,
        key=lambda record: (
            STATUS_PRECEDENCE.get(str(record.get("operational_status")), 0),
            record.get("total_amount") or 0,
            str(record.get("date") or ""),
        ),
    )

    # Keep the earliest sighting as the incident date: that is when the car was
    # actually parked, and it is what open-case aging has to measure from.
    earliest = min(
        (r.get("date") for r in candidates if r.get("date")),
        default=winner.get("date"),
    )
    merged = dict(winner)
    merged["date"] = earliest

    others = sorted({str(r.get("source_file")) for r in candidates if r is not winner})
    issues.append(
        Issue(
            str(winner.get("source_file")),
            int(winner.get("_source_row") or 0),
            winner.get("incident_id"),
            "ticket_number",
            "Ticket also appears on " + ", ".join(others) + "; kept the furthest-resolved record",
            winner.get("operational_status"),
        )
    )
    return merged


def consolidate_hot_ticket_records(
    records: list[dict[str, Any]],
    issues: list[Issue] | None = None,
) -> list[dict[str, Any]]:
    """
    Reduce raw hot-ticket rows to one record per physical ticket.

    Two passes, because the same ticket number repeats for two different
    reasons and they need opposite treatment:

    1. within one sheet  -> extra nights of the same stay, so amounts are summed
    2. across sheets     -> the same ticket carried forward, so one record wins
    """
    issues = issues if issues is not None else []

    exact_keys = [
        "date",
        "ticket_number",
        "name",
        "fosse_reservation_name",
        "folio",
        "rate",
        "tax",
        "operational_status",
        "source_file",
    ]
    unique: list[dict[str, Any]] = []
    seen_exact: set[tuple[Any, ...]] = set()
    for record in records:
        key = tuple(record.get(field) for field in exact_keys)
        if key in seen_exact:
            continue
        seen_exact.add(key)
        unique.append(record)

    per_sheet: dict[tuple[str, str], list[dict[str, Any]]] = {}
    ungrouped: list[dict[str, Any]] = []
    for record in unique:
        ticket = record.get("ticket_number")
        if ticket:
            key = (str(record.get("source_file")), str(ticket))
            per_sheet.setdefault(key, []).append(record)
        else:
            ungrouped.append(record)

    by_ticket: dict[str, list[dict[str, Any]]] = {}
    for (_, ticket), group in per_sheet.items():
        by_ticket.setdefault(ticket, []).append(_sum_group(group))

    consolidated = [
        _merge_across_sheets(candidates, issues) for candidates in by_ticket.values()
    ]
    return consolidated + ungrouped


def resolve_id_collisions(
    records: list[dict[str, Any]],
    issues: list[Issue],
) -> list[dict[str, Any]]:
    """
    Collapse records that resolve to the same incident id.

    A missed-parking incident is identified by date + folio, so the same guest
    appearing on both a monthly outstanding sheet and a Completed sheet lands
    on one id. That is a carry-forward, not two events. The furthest-resolved
    record wins, the same rule the hot-ticket merge uses — otherwise which copy
    survived would depend on the order files happened to be read, and a charge
    already collected could be reported as still outstanding.
    """
    grouped: dict[str, list[dict[str, Any]]] = {}
    order: list[str] = []
    for record in records:
        incident_id = str(record.get("incident_id"))
        if incident_id not in grouped:
            order.append(incident_id)
        grouped.setdefault(incident_id, []).append(record)

    resolved: list[dict[str, Any]] = []
    for incident_id in order:
        group = grouped[incident_id]
        if len(group) == 1:
            resolved.append(group[0])
            continue

        winner = max(
            group,
            key=lambda record: (
                STATUS_PRECEDENCE.get(str(record.get("operational_status")), 0),
                record.get("total_amount") or 0,
            ),
        )
        others = sorted({str(r.get("source_file")) for r in group if r is not winner})
        issues.append(
            Issue(
                str(winner.get("source_file")),
                0,
                incident_id,
                "incident_id",
                "Same incident also appears on " + ", ".join(others)
                + f"; kept the '{winner.get('operational_status')}' record",
                len(group),
            )
        )
        resolved.append(winner)

    return resolved


def reconcile_control_totals(
    sources: dict[str, pd.DataFrame],
    issues: list[Issue],
) -> None:
    """
    Check each monthly sheet's parsed rows against its own footer balance.

    Run on the raw extracted rows, before cross-sheet consolidation, because
    the footer is a point-in-time snapshot of that month's outstanding balance.
    Any variance is reported rather than corrected: the sheet may be stale, or
    the parser may have missed a row, and only a person can say which.
    """
    from .monthly import read_control_totals

    per_file: dict[str, dict[str, float]] = {}
    for block, frame in sources.items():
        if frame.empty or "_source_file" not in frame.columns:
            continue
        for _, row in frame.iterrows():
            origin = clean_text(row.get("_source_file"))
            if origin is None or clean_text(row.get("_sheet_disposition")) != "outstanding":
                continue
            rate = clean_money(row.get("rate")) or 0
            tax = clean_money(row.get("tax")) or 0
            per_file.setdefault(origin, {}).setdefault(block, 0.0)
            per_file[origin][block] += rate + tax

    for origin, blocks in sorted(per_file.items()):
        path = MONTHLY_DIR / origin
        if not path.exists():
            continue
        declared = read_control_totals(path)
        for block, computed in sorted(blocks.items()):
            expected = declared.get(block)
            if expected is None:
                continue
            variance = round(computed - expected, 2)
            if abs(variance) >= 0.01:
                issues.append(
                    Issue(
                        origin,
                        0,
                        None,
                        "control_total",
                        f"{block.replace('_', ' ')} rows sum to ${computed:,.2f} but the "
                        f"sheet footer reports ${expected:,.2f} (variance ${variance:+,.2f})",
                        expected,
                    )
                )


def transform_sources(
    sources: dict[str, pd.DataFrame],
    source_year: int,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    issues: list[Issue] = []
    records: list[dict[str, Any]] = []

    reconcile_control_totals(sources, issues)

    hot = normalize_columns(sources["hot_tickets"]).replace(r"^\s*$", pd.NA, regex=True).dropna(how="all")
    missed = normalize_columns(sources["missed_parking"]).replace(r"^\s*$", pd.NA, regex=True).dropna(how="all")
    hot_records: list[dict[str, Any]] = []

    for source_row, row in hot.iterrows():
        origin, row_number = provenance(row, source_row)
        date = parse_date(row.get("date"), source_year)
        ticket_number = clean_identifier(row.get("ticket"))
        ticket_name = clean_text(row.get("name"))
        fosse_name = clean_text(first_present(row, "fosse name", "fosse res. name"))
        name = fosse_name or ticket_name
        folio = clean_identifier(row.get("folio"))
        rate = clean_money(row.get("rate"))
        tax = clean_money(row.get("tax"))
        nights = stay_nights(row.get("nights"))
        total = round(rate + tax, 2) if rate is not None and tax is not None else None

        # The monthly workbooks carry their outcome in the file name; the flat
        # exports carry it in a Status column. Prefer the sheet-level answer.
        disposition = clean_text(row.get("_sheet_disposition"))
        sheet_statuses = disposition_statuses(disposition)
        if sheet_statuses is not None:
            operational_status, charge_status = sheet_statuses
        else:
            operational_status = normalize_hot_status(row.get("status"))
            charge_status = normalize_hot_charge_status(row.get("status"))

        # A row's own CHARGED cell may disagree with the sheet it came from.
        # The sheet wins, but the disagreement is worth a human looking at.
        row_charge = normalize_charge_cell(row.get("charged"))
        if row_charge == "No Charge Due":
            operational_status, charge_status = "Found", "No Charge Due"
        elif sheet_statuses is not None and row_charge is not None and row_charge != charge_status:
            issues.append(
                Issue(
                    origin,
                    row_number,
                    None,
                    "charge_status",
                    f"Row is marked '{clean_text(row.get('charged'))}' but sits on a "
                    f"'{disposition}' sheet; sheet disposition used",
                    row.get("charged"),
                )
            )

        recovered, outstanding, lost = revenue_fields(charge_status, operational_status, total)
        incident_id = deterministic_id(
            "HT",
            date,
            ticket_number,
            [date, ticket_number, name, folio, rate, tax, origin],
        )

        if date is None:
            inferred = period_end_date(row.get("_period"), source_year)
            if inferred is not None:
                date = inferred
                issues.append(
                    Issue(
                        origin,
                        row_number,
                        incident_id,
                        "date",
                        f"Date cell was blank; dated to the end of the reporting period ({inferred})",
                        row.get("date"),
                    )
                )
            else:
                issues.append(Issue(origin, row_number, incident_id, "date", "Date could not be parsed", row.get("date")))
        if rate is None:
            issues.append(Issue(origin, row_number, incident_id, "rate", "Rate is missing or malformed", row.get("rate")))
        if tax is None:
            issues.append(Issue(origin, row_number, incident_id, "tax", "Tax is missing or malformed", row.get("tax")))
        if not ticket_number:
            issues.append(Issue(origin, row_number, incident_id, "ticket_number", "Hot ticket has no ticket number", row.get("ticket")))
        if nights > 1:
            issues.append(
                Issue(
                    origin,
                    row_number,
                    incident_id,
                    "nights",
                    f"Sheet notes a {nights}-night stay but bills one night; "
                    "extra nights may be unbilled",
                    nights,
                )
            )

        hot_records.append(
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
                    "operational_status": operational_status,
                    "charge_status": charge_status,
                    "recovered_amount": recovered,
                    "outstanding_loss": outstanding,
                    "lost_revenue": lost,
                    "source_file": origin,
                    "_source_row": row_number,
                }
            )
        )

    for record in consolidate_hot_ticket_records(hot_records, issues):
        source_row = int(record.pop("_source_row", 0) or 0)
        origin = str(record.get("source_file") or "unknown.csv")
        record.pop("_nights", None)
        if not record.get("folio"):
            issues.append(Issue(origin, source_row, record["incident_id"], "folio", "Folio is missing", None))
        if record.get("charge_status") == "Unknown":
            issues.append(
                Issue(
                    origin,
                    source_row,
                    record["incident_id"],
                    "charge_status",
                    "Hot ticket status does not map to charge status",
                    record.get("operational_status"),
                )
            )
        records.append(record)

    for source_row, row in missed.iterrows():
        origin, row_number = provenance(row, source_row)
        date = parse_date(row.get("date"), source_year)
        name = clean_text(row.get("name"))
        folio = clean_identifier(row.get("folio"))
        rate = clean_money(row.get("rate"))
        tax = clean_money(row.get("tax"))
        total = round(rate + tax, 2) if rate is not None and tax is not None else None

        disposition = clean_text(row.get("_sheet_disposition"))
        sheet_statuses = disposition_statuses(disposition)
        if sheet_statuses is not None:
            operational_status, charge_status = sheet_statuses
        else:
            operational_status = normalize_missed_operational_status(row)
            charge_status = normalize_charge_status(row.get("charged"))

        row_charge = normalize_charge_cell(row.get("charged"))
        if row_charge == "No Charge Due":
            operational_status, charge_status = "Found", "No Charge Due"
        elif sheet_statuses is not None and row_charge is not None and row_charge != charge_status:
            issues.append(
                Issue(
                    origin,
                    row_number,
                    None,
                    "charge_status",
                    f"Row is marked '{clean_text(row.get('charged'))}' but sits on a "
                    f"'{disposition}' sheet; sheet disposition used",
                    row.get("charged"),
                )
            )

        # A reverse-folio reference means the guest had already checked out and
        # the charge had to be posted against a rebuilt folio.
        reverse_folio = clean_identifier(row.get("c/o rvs folio"))
        if reverse_folio and sheet_statuses is None:
            operational_status = "Gone"

        recovered, outstanding, lost = revenue_fields(charge_status, operational_status, total)
        incident_id = deterministic_id("MP", date, folio, [date, name, folio, rate, tax, origin])

        if date is None:
            inferred = period_end_date(row.get("_period"), source_year)
            if inferred is not None:
                date = inferred
                issues.append(
                    Issue(
                        origin,
                        row_number,
                        incident_id,
                        "date",
                        f"Date cell was blank; dated to the end of the reporting period ({inferred})",
                        row.get("date"),
                    )
                )
            else:
                issues.append(Issue(origin, row_number, incident_id, "date", "Date could not be parsed", row.get("date")))
        if rate is None:
            issues.append(Issue(origin, row_number, incident_id, "rate", "Rate is missing or malformed", row.get("rate")))
        if tax is None:
            issues.append(Issue(origin, row_number, incident_id, "tax", "Tax is missing or malformed", row.get("tax")))
        if not folio:
            issues.append(Issue(origin, row_number, incident_id, "folio", "Folio is missing", row.get("folio")))
        if charge_status == "Unknown":
            issues.append(Issue(origin, row_number, incident_id, "charge_status", "Charge status is blank or unrecognized", row.get("charged")))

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
                    "operational_status": operational_status,
                    "charge_status": charge_status,
                    "recovered_amount": recovered,
                    "outstanding_loss": outstanding,
                    "lost_revenue": lost,
                    "source_file": origin,
                }
            )
        )

    records = resolve_id_collisions(records, issues)

    incidents = pd.DataFrame(records, columns=CANONICAL_COLUMNS)
    before = len(incidents)
    incidents = incidents.drop_duplicates(subset=["incident_id"], keep="first")
    if len(incidents) < before:
        # Safety net only: resolve_id_collisions should already have merged
        # these deliberately, so anything caught here is worth investigating.
        duplicated = before - len(incidents)
        issues.append(
            Issue("combined", 0, None, "incident_id", f"Dropped {duplicated} unresolved duplicate record(s)", None)
        )

    incidents = incidents.sort_values(
        by=["date", "incident_id"],
        ascending=[False, True],
        na_position="last",
    ).reset_index(drop=True)
    quality = pd.DataFrame([issue.as_dict() for issue in issues])
    return incidents, quality
