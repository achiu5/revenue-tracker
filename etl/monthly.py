"""
Parse the monthly valet workbook exports.

These sheets are shaped very differently from the flat per-type CSVs in
``data/raw``. A single file holds **two tables side by side**::

    row 0   MISSED PARKING,,,,,,, ,HOT TICKET,,,,,,,,
    row 1   DATE,NAME,FOLIO,RATE,tax,CHARGED,C/O RVS FOLIO,,DATE,TICKET,...
    row 2+  ...missed-parking columns... , <spacer> , ...hot-ticket columns...

The two blocks are independent: a row may carry a hot ticket and no missed
parking, or the reverse, so they cannot be read as one record per line. The
file also ends with summary rows ("TOTAL POTENTIAL MISSED REVENUE") that are
totals, not incidents, and must never become records.

Disposition comes from the file name, not the row:

    "...(Completed).csv"  -> the incident was found and charged  (recovered)
    "...(MONTH).csv"      -> still outstanding                   (missed revenue)

Per-row CHARGED cells in these exports are inconsistently filled, so the file
name is treated as authoritative and any row whose own CHARGED cell disagrees
is flagged in the data-quality report rather than silently reconciled.
"""

from __future__ import annotations

from pathlib import Path
import re

import pandas as pd

#: Disposition tags carried on every extracted row.
COMPLETED = "completed"
#: On the outstanding list of a *closed* month — never matched, realized loss.
OUTSTANDING = "outstanding"
#: On the outstanding list of a month still being worked — genuinely open.
OUTSTANDING_OPEN = "outstanding_open"

#: Banner text that opens each block in row 0.
MISSED_BANNER = "missed parking"
HOT_BANNER = "hot ticket"

#: Rows containing any of these are totals/footers, not incidents.
SUMMARY_PATTERN = re.compile(
    r"(missed valet log postings"
    r"|current balance"
    r"|total potential"
    r"|grand total"
    r"|sub\s*total"
    r"|^total$)",
    re.IGNORECASE,
)

#: Source header -> canonical field name, per block. Headers are matched after
#: lowercasing and whitespace collapsing so "tax", "TAX" and " Tax " all land.
MISSED_HEADER_MAP = {
    "date": "date",
    "name": "name",
    "folio": "folio",
    "rate": "rate",
    "tax": "tax",
    "charged": "charged",
    "c/o rvs folio": "c/o rvs folio",
    "c/o": "checked out",
    "checked out": "checked out",
}

HOT_HEADER_MAP = {
    "date": "date",
    "ticket": "ticket",
    "ticket name": "name",
    "fosse res. name": "fosse res. name",
    "fosse res name": "fosse res. name",
    "fosse name": "fosse res. name",
    "folio": "folio",
    "rate": "rate",
    "tax": "tax",
    "charged": "charged",
    "# of nights": "nights",
    "number of nights": "nights",
}


def _norm(value: object) -> str:
    """Lowercase and collapse whitespace, for header and banner matching."""
    return re.sub(r"\s+", " ", str(value)).strip().lower()


#: Header spellings that differ between the flat exports and the monthly
#: workbooks but mean the same field.
HEADER_ALIASES = {
    "fosse name": "fosse res. name",
    "fosse res name": "fosse res. name",
    "ticket name": "name",
    "c/o": "checked out",
    "c/o?": "checked out",
    "# of nights": "nights",
    "number of nights": "nights",
}


def normalize_header(value: object) -> str:
    """Normalize one column header to the shared vocabulary."""
    text = _norm(value)
    return HEADER_ALIASES.get(text, text)


def disposition_for(path: Path, open_periods: set[str] | None = None) -> str:
    """
    Read the disposition out of the file name.

    Anything not explicitly marked "(Completed)" is on that month's outstanding
    list. Whether that means "still workable" or "written off" depends on
    whether the month has closed: a month-end report is final, so its leftovers
    are realized loss, but a report for a month still in progress is a live
    work queue. `open_periods` names the periods still being worked.
    """
    if "completed" in path.stem.lower():
        return COMPLETED
    period = period_for(path)
    if open_periods and period in open_periods:
        return OUTSTANDING_OPEN
    return OUTSTANDING


def period_for(path: Path) -> str | None:
    """
    Extract the reporting period from a name like "06 JUNE(Completed)".

    Used only for provenance in the quality report; dates on the rows
    themselves remain the source of truth for when an incident occurred.
    """
    match = re.match(r"\s*(\d{1,2})\s*[-_ ]?\s*([A-Za-z]+)", path.stem)
    if not match:
        return None
    return f"{int(match.group(1)):02d} {match.group(2).upper()}"


def _find_block_starts(banner_row: pd.Series) -> tuple[int | None, int | None]:
    """Locate the first column of each block from the row-0 banner text."""
    missed_start: int | None = None
    hot_start: int | None = None
    for position, cell in enumerate(banner_row):
        text = _norm(cell)
        if not text:
            continue
        if MISSED_BANNER in text and missed_start is None:
            missed_start = position
        elif HOT_BANNER in text and hot_start is None:
            hot_start = position
    return missed_start, hot_start


def _slice_block(
    frame: pd.DataFrame,
    header_row: pd.Series,
    start: int,
    stop: int,
    header_map: dict[str, str],
) -> pd.DataFrame:
    """
    Cut one block out of the sheet and rename its columns canonically.

    Columns whose header is blank (the spacer between blocks, and the unnamed
    trailing column on the Completed exports) are dropped. Unrecognized headers
    are kept under their normalized name so nothing is lost silently.
    """
    columns: dict[int, str] = {}
    for position in range(start, stop):
        if position >= frame.shape[1]:
            break
        header = _norm(header_row.iloc[position])
        if not header:
            continue
        columns[position] = header_map.get(header, header)

    if not columns:
        return pd.DataFrame()

    block = frame.iloc[:, list(columns)].copy()
    block.columns = list(columns.values())
    # A repeated header (e.g. two "folio" columns) would make row.get()
    # ambiguous downstream, so keep the first occurrence only.
    return block.loc[:, ~block.columns.duplicated()]


#: Columns added by the extractor, excluded from the "is this row real?" test.
PROVENANCE_COLUMNS = {"_source_row", "_source_file", "_sheet_disposition", "_period"}

#: A row is only an incident if it carries at least one of these. The exports
#: are padded with hundreds of formula rows holding nothing but a "$-" in the
#: rate or tax column; those are spreadsheet filler, not events, and counting
#: them would inflate every case count on the dashboard.
IDENTITY_COLUMNS = ("date", "name", "folio", "ticket", "fosse res. name")

#: Money placeholders that mean "no value", not "zero dollars".
BLANK_MONEY = re.compile(r"^\s*\$?\s*[-–—]?\s*$")


def _drop_noise(block: pd.DataFrame, summary_mask: pd.Series) -> pd.DataFrame:
    """
    Remove summary/footer rows and padding rows.

    Emptiness is judged on the sheet's own columns only — the provenance
    columns are always populated, so including them would make every row look
    real and carry the other block's rows across as empty records.
    """
    block = block.loc[~summary_mask]

    identity = [c for c in IDENTITY_COLUMNS if c in block.columns]
    if not identity:
        return block.iloc[0:0]

    has_identity = (
        block[identity]
        .apply(lambda col: col.map(lambda v: bool(str(v).strip())))
        .any(axis=1)
    )
    return block.loc[has_identity]


def read_monthly_workbook(
    path: Path,
    open_periods: set[str] | None = None,
) -> dict[str, pd.DataFrame]:
    """
    Split one monthly export into its hot-ticket and missed-parking tables.

    Returns frames whose columns match the flat per-type CSVs already consumed
    by the transform, plus provenance columns (``_source_file``,
    ``_source_row``, ``_sheet_disposition``, ``_period``) that let the
    transform attribute rows and honour the file-level disposition.
    """
    raw = pd.read_csv(path, dtype=str, keep_default_na=False, header=None)
    if raw.empty:
        return {"hot_tickets": pd.DataFrame(), "missed_parking": pd.DataFrame()}

    banner_row = raw.iloc[0]
    missed_start, hot_start = _find_block_starts(banner_row)
    if missed_start is None and hot_start is None:
        raise ValueError(
            f"{path.name}: no 'MISSED PARKING' or 'HOT TICKET' banner found in the first row"
        )

    header_row = raw.iloc[1]
    body = raw.iloc[2:].reset_index(drop=True)

    # Spreadsheet row numbers, for the quality report: +1 for zero-indexing and
    # +2 for the banner and header rows that were consumed above.
    source_rows = pd.Series(range(len(body)), index=body.index) + 3

    # A summary line only fills the left-hand block, so testing the whole row is
    # safe and catches footers wherever they land.
    summary_mask = body.apply(
        lambda row: any(SUMMARY_PATTERN.search(str(cell)) for cell in row if str(cell).strip()),
        axis=1,
    )

    disposition = disposition_for(path, open_periods)
    period = period_for(path)

    def finish(block: pd.DataFrame) -> pd.DataFrame:
        if block.empty:
            return block
        block = block.assign(_source_row=source_rows)
        block = _drop_noise(block, summary_mask)
        if block.empty:
            return block
        return block.assign(
            _source_file=path.name,
            _sheet_disposition=disposition,
            _period=period,
        ).reset_index(drop=True)

    missed_stop = hot_start if hot_start is not None else raw.shape[1]
    missed = (
        finish(_slice_block(body, header_row, missed_start, missed_stop, MISSED_HEADER_MAP))
        if missed_start is not None
        else pd.DataFrame()
    )
    hot = (
        finish(_slice_block(body, header_row, hot_start, raw.shape[1], HOT_HEADER_MAP))
        if hot_start is not None
        else pd.DataFrame()
    )

    return {"hot_tickets": hot, "missed_parking": missed}


def read_monthly_workbooks(
    paths: list[Path],
    open_periods: set[str] | None = None,
) -> dict[str, list[pd.DataFrame]]:
    """Parse every monthly export, grouped by incident type."""
    hot: list[pd.DataFrame] = []
    missed: list[pd.DataFrame] = []
    for path in sorted(paths):
        blocks = read_monthly_workbook(path, open_periods)
        if not blocks["hot_tickets"].empty:
            hot.append(blocks["hot_tickets"])
        if not blocks["missed_parking"].empty:
            missed.append(blocks["missed_parking"])
    return {"hot_tickets": hot, "missed_parking": missed}


#: Footer labels that carry a control total, mapped to the block they cover.
CONTROL_TOTAL_LABELS = {
    "missed valet log postings": "missed_parking",
    "hot ticket current balance": "hot_tickets",
    "total potential missed revenue": "total",
}


def read_control_totals(path: Path) -> dict[str, float]:
    """
    Pull the operator's own totals out of the sheet footer.

    The monthly exports end with hand-maintained balances — "HOT TICKET CURRENT
    BALANCE", "TOTAL POTENTIAL MISSED REVENUE". They are not incidents, but
    they are a free checksum: if the parser's sum of a block does not match the
    figure the front office has been reporting, one of the two is wrong and
    somebody needs to know which. Returned keyed by block.
    """
    raw = pd.read_csv(path, dtype=str, keep_default_na=False, header=None)
    totals: dict[str, float] = {}

    for _, row in raw.iterrows():
        cells = [str(cell) for cell in row]
        label_index = None
        block = None
        for position, cell in enumerate(cells):
            key = _norm(cell)
            if key in CONTROL_TOTAL_LABELS:
                label_index, block = position, CONTROL_TOTAL_LABELS[key]
                break
        if block is None or label_index is None:
            continue

        # The amount sits in the first cell to the right that parses as money.
        for cell in cells[label_index + 1 :]:
            amount = _parse_money(cell)
            if amount is not None:
                totals[block] = amount
                break

    return totals


def _parse_money(value: object) -> float | None:
    """Minimal money parser, local to keep this module import-free of transform."""
    text = re.sub(r"[$,\s]", "", str(value)).strip()
    if not text or text in {"-", "–", "—"}:
        return None
    try:
        return round(float(text), 2)
    except ValueError:
        return None
