# Valet Revenue Recovery

Internal operations and finance dashboard for tracking valet revenue leakage at a
hotel property — how much parking revenue is currently at risk, why, whether the
backlog is growing, and how much has been recovered.

Replaces the day-to-day function of `Valet_Tracker_Simple.xlsx` while keeping that
workbook as the source of record.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build
npm run typecheck
```

Stack: Vite · React 19 · TypeScript · Recharts · hand-written CSS with a design-token layer.

---

## Architecture

The governing rule: **no component computes money.** Every KPI, chart series, and
badge comes from a pure function in `selectors/`. That is what keeps a figure in a
card and a figure in a table from ever disagreeing, and it is what makes the
Microsoft Graph migration a one-file change.

```
src/
  types/        ValetCase model, enums, data-quality flags, raw workbook shapes
  data/         seeded mock workbook (deliberately messy)
  services/     ValetDataSource interface · mock impl · Graph impl
  utils/        date + money parsing, normalization
  selectors/    ALL calculations: filters, kpis, timeseries, breakdowns, trends
  hooks/        useCases (load + normalize) · useFilters (URL-synced) · sorting · theme
  components/   ui/ · charts/ · case/ · layout/
  pages/        Overview · ActiveCases · Completed · Trends
```

Data flows one way and narrows once:

```
ValetDataSource.fetchWorkbook()   → RawWorkbook   (untrusted spreadsheet cells)
normalizeWorkbook()               → DerivedCase[] (typed, flagged, derived)
applyFilters()                    → DerivedCase[] (one filter implementation)
selectors/*                       → numbers       (one calculation per metric)
components                        → pixels        (formatting only)
```

---

## Data model

`ValetCase` normalizes both source sheets into one shape. Derived fields live on
`DerivedCase` and are computed only in `deriveCase()`:

| Derived | Definition |
|---|---|
| `amountAtRisk` | `rate + tax` |
| `isUnresolved` | resolution ∈ {OPEN, INVESTIGATING} |
| `daysOpen` | `(resolutionDate ?? today) − dateReported` |
| `agingBucket` | 0–1 / 2–3 / 4–7 / 8–14 / 15+ days |
| `workState` | Needs match → needs charge → needs reversal |
| `priorityScore` | 0–100; age 45pts, departed guest 25, unmatched 20, dollars 10 |

**Three terminal states recover $0** — `RESOLVED_NO_CHARGE`, `DUPLICATE`,
`WRITTEN_OFF`. They clear the exposure without money coming back. Treating them
as recoveries would inflate the recovery rate, so they are counted separately as
realized loss.

### Data quality

The source is messy, so normalization flags rather than deletes. A suspicious
record that is silently dropped is indistinguishable from revenue that was never
at risk. Flags include missing folio, unparseable date, tax not matching rate,
duplicate ticket number, unrecognized status text, and `CONTRADICTORY_STATUS` —
a row reading "open" that already carries a resolution date or a posted charge.
Flagged rows are kept, counted, and surfaced behind the **Needs review** filter.

---

## KPI definitions

| KPI | Formula |
|---|---|
| Current potential revenue loss | `Σ amountAtRisk where isUnresolved` |
| Missed parking / hot ticket at risk | same, filtered by `caseType` |
| Open cases | `count(isUnresolved)` |
| Revenue recovered | `Σ amountRecovered where resolutionDate ∈ range` |
| Recovery rate | `Σ recovered ÷ Σ amountAtRisk` over cases **closed** in range |
| Avg / median resolution time | `resolutionDate − dateReported`, closed in range |
| Average case age | `today − dateReported`, unresolved only |
| Net change | `newAtRisk(range) − exposure cleared(range)` |
| Clearance ratio | `cases closed ÷ cases opened` in range |

### Two cohorting rules

These are the load-bearing decisions, and mixing them up is how dashboards like
this start lying:

- **At-risk figures cohort on `dateReported`** — leakage that occurred in the window.
- **Recovered figures cohort on `resolutionDate`** — money collected in the window,
  regardless of when the case arrived.

A case reported in June and collected in August is August's recovery. This is why
`computeOverviewKpis` takes two sets: the fully filtered one, and the same
non-date filters *without* the range.

Recovery rate's denominator deliberately excludes still-open cases. A rate you can
improve by leaving cases open is not a rate worth reporting.

The Overview's primary card shows all-time open value as secondary context
whenever the selected window hides open cases — otherwise a manager on "This week"
reads a reassuring number while older cases quietly rot outside the window.

---

## Charts

| Chart | Why this form |
|---|---|
| Missed-revenue area + flow bars, two stacked panels | The running total is a *stock* (thousands), daily flows are a *flow* (~$60). One axis squashes the flows; a second y-axis would let the two be scaled independently, which is how these charts mislead. Two panels, shared x, with an explicit rule between them so the axes don't read as one scale. |
| Category: horizontal bars | Two categories, two measures ($ and case count). A pie shows one measure and forces an angle comparison to do it. |
| Aging: ordered bars, single blue ramp | Buckets are ordinal magnitude, not identity. Older reads darker without painting the UI red. |
| Resolution time: median line + IQR band | A mean hides the case that sat 24 days — the one worth investigating. |
| KPI sparklines | Direction without a second chart. |

Colors come from a CVD-validated palette: blue `#2a78d6` missed parking, orange
`#eb6834` hot tickets, aqua `#1baf7a` recovered. Worst all-pairs deutan ΔE 9.2
light / 9.4 dark. Aqua sits at 2.74:1 on the light surface, so it always ships
with a direct text label — series color never carries meaning alone anywhere.

Entry animations are disabled everywhere: a re-filtered dashboard should show
numbers immediately, and Recharts' rAF-driven reveal never fires in a
backgrounded tab, leaving charts permanently blank.

---

## The ETL pipeline

```bash
python run_etl.py     # data/raw/** -> data/processed/**
```

Two raw layouts feed one canonical dataset:

| Source | Layout | Status comes from |
|---|---|---|
| `data/raw/hot_tickets.csv`, `missed_parking.csv` | flat, one incident type per file | the row's own `Status` column |
| `data/raw/monthly/*.csv` | **two tables side by side in one sheet** | **the file name** |

Add a new month by dropping its CSV into `data/raw/monthly/` — the file name
carries both the period and the outcome, so no config change is needed.

### The monthly workbook format

```
row 0   MISSED PARKING,,,,,,, ,HOT TICKET,,,,,,,,
row 1   DATE,NAME,FOLIO,RATE,tax,CHARGED,C/O RVS FOLIO,,DATE,TICKET,TICKET NAME,...
row 2+  ...missed-parking block... , <spacer> , ...hot-ticket block...
...
footer  MISSED VALET LOG POSTINGS / HOT TICKET CURRENT BALANCE / TOTAL POTENTIAL MISSED REVENUE
```

The two blocks are independent — a line may hold a hot ticket and no missed
parking, or the reverse — so the sheet cannot be read one record per line. Each
block is sliced out separately by `etl/monthly.py` and normalized to the same
column vocabulary as the flat exports.

**Disposition comes from the file name**, per the operational workflow:

* `...(Completed).csv` → the car was found and the charge posted → **recovered**
* anything else (`...(MONTH).csv`) → still on the list when the month closed →
  never matched, never will be → **realized loss** (`Gone`)

A monthly workbook is a month-end close-out, so its outstanding list is final:
those cars were never resolved. They are booked as lost, not as a live backlog —
otherwise thousands of dollars sit in "currently recoverable" forever and the
queue looks actionable when there is nothing left to work.

For a month **still in progress** that is wrong: those cases are genuinely open.
List the period in `OPEN_PERIODS` in `etl/config.py` (e.g. `{"08 AUGUST"}`) and
its rows stay `Unresolved`; remove it once the month closes.

The per-row `CHARGED` cells in these exports are only patchily filled, so the
file name is authoritative. Rows whose own cell disagrees are **flagged**, not
reconciled, so a person can decide which is right.

Rows with a blank date are dated to the end of their reporting period and
flagged as inferred. Left undated they fall out of every date-scoped view — not
open, not reportable as closed — and their dollars disappear from the dashboard
entirely.

### Reconciliation against the sheets' own totals

The monthly sheets end with hand-maintained balances. Those are not incidents,
but they are a free checksum, so the pipeline parses them and compares each
block against its own footer. Three of the four blocks currently reconcile to
the cent; the fourth is reported as a variance rather than quietly absorbed:

```
06 JUNE(MONTH).csv  hot tickets rows sum to $1,427.80 but the sheet footer
                    reports $1,492.70 (variance $-64.90)
```

This check also settled how `# OF NIGHTS` should be treated: July's footer of
$2,466.20 is exactly 38 rows x $64.90 *including* the row marked 2 nights, so
the column is **not** a billing multiplier. Multi-night rows are surfaced as a
quality note instead, in case the extra night was never billed.

### Two reasons a ticket number repeats — handled oppositely

1. **Within one sheet** — extra nights of the same stay. The flat exports write
   one row per night, so amounts are **summed** (ticket 103845 -> 4 nights ->
   $259.60).
2. **Across sheets** — the same ticket carried forward month to month until
   someone matched it. Exactly **one record survives**, the furthest through
   the workflow (Found beats Gone beats Unresolved), dated at its earliest
   sighting so open-case aging measures from when the car was actually parked.

Summing case 2 would book the same unpaid ticket once per report it appeared
on — the precise double-count these reports exist to expose. Ticket 102861
appears on three sheets and collapses to one charged incident.

Missed-parking rows are keyed on date + folio and merged by the same rule, so
which copy survives never depends on the order files happened to be read.

### The three-way ledger

Every incident's amount lands in exactly one bucket, and validation enforces
that `recovered + outstanding + lost == total`:

| Bucket | Meaning | Current |
|---|---|---|
| `recovered_amount` | charge posted | $8,752.70 |
| `outstanding_loss` | **still open and still collectible** — the number to act on | $389.40 |
| `lost_revenue` | never matched, charge never posted — realized loss | $3,764.20 |

"Not charged" covers two states with opposite meaning to the business, and
collapsing them is what made the ETL and the dashboard disagree: the UI has
always treated `Gone` as written off, so the ETL's old single `outstanding_loss`
reported dollars the dashboard simultaneously showed as $0 at risk. Splitting
them makes both sides tell the same story — the Overview's "current potential
revenue loss" now equals `outstanding_loss` exactly.

### Missed revenue vs. revenue at risk

The running line on "Revenue loss over time" is **missed revenue**: parking
revenue that was never collected, cumulative. It rises when a charge goes
unposted and falls **only** when money actually arrives, or when an amount
proves never to have been owed (a park package, or a duplicate of an incident
already counted).

A write-off does *not* bring it down. Closing a case because the car is gone is
not the same as getting paid — the revenue is still missed, permanently. An
earlier version of this chart subtracted write-offs as though they cleared the
balance, which drew a line falling to zero across months where nothing was
recovered at all.

That makes it a different measure from the "current potential revenue loss" KPI,
and both are needed:

| | Question it answers | All time |
|---|---|---|
| Missed revenue (chart line) | How much have we failed to collect? | $4,153.60 |
| Current potential revenue loss (KPI) | How much can we still go get? | $389.40 |

The chart's tooltip carries the still-collectible slice for each day so the two
never look contradictory.

### Park package

`PARK PACKAGE` in the CHARGED column is a fourth outcome: parking was bundled
into the room rate, so nothing was ever owed. It resolves with $0 recovered and
$0 outstanding. Folding it into "Not Charged" would book phantom revenue loss;
folding it into "Charged" would overstate recovery.

### Validation

`python run_etl.py` fails loudly rather than publishing a bad dataset. Beyond
schema and duplicate-id checks it asserts that every date lands in 2000-2100,
that status vocabularies match the TypeScript contract, that no incident is
both recovered and outstanding, and that `recovered + outstanding == total`.

The date window exists because of a real failure: `parse_date` leaned on the
datetime library's fallback year for bare "6-Jun" values. pandas 2 filled in
1900 and pandas 3 fills in year 1, so a version bump silently moved 169 of 197
dates two millennia into the past. Nothing raised, every row still parsed, and
open-case aging became a six-figure day count. The parser now supplies the
reporting year explicitly and never relies on a library default.

---

## Connecting to Microsoft Graph

`src/services/graphDataSource.ts` is a complete implementation. To go live:

1. Register an Entra ID app with delegated `Files.ReadWrite.All` (or
   `Sites.ReadWrite.All`) and `User.Read`.
2. Add `@azure/msal-browser` and wire `acquireTokenSilent` into `getAccessToken`.
3. Find the workbook's drive item id once:
   `GET /sites/{host}:/sites/{path}:/drive/root:/Valet_Tracker_Simple.xlsx`
4. Uncomment the `GraphDataSource` block in `src/services/index.ts`.

Nothing above the service layer changes. Reads go through the **table** API
(`/workbook/tables/{name}/rows`) rather than cell ranges, so inserted columns and
reordered rows don't break the integration, and the row indexes it returns map
directly onto the `source.rowIndex` each case carries — which is what makes
write-back addressable. A persistent workbook session with `persistChanges: true`
is opened for writes and transparently re-created when it expires.

---

## Issues found in the current workbook

Read from `Valet_Tracker_Simple.xlsx` (2 sheets, 20 rows each):

1. **No Completed sheet exists.** Resolved hot cars are marked in place; missed
   parking has no resolution concept at all. Revenue recovered and time-to-resolution
   are currently **uncomputable** from the source.
2. **No resolution date anywhere** — so average resolution time cannot exist today.
3. **Two incompatible status vocabularies**: Missed Parking's `Charged` Yes/No vs
   Hot Cars' five-value text. Different sheets, different meanings of "done".
4. **`Charged = Yes` is ambiguous** — it cannot distinguish "charge posted" from
   "guest gone, folio reversed, money lost." Opposite financial outcomes, identical cell.
5. **Missing folios are blank and unflagged.** Four Hot Cars rows have none; those
   are the highest-risk records and they are invisible.
6. **No dedup key.** Ticket names repeat across rows; "Duplicate" is a manual judgment.
7. **Dates stored as raw serials**, with no created/updated timestamps, so aging is unauditable.
8. **Rate and tax hardcoded to 59 / 4.87** on every row. Tax is 8.25%, so this
   won't survive a rate change, an event rate, or a discounted stay.

The model here is a superset of both the workbook and the described workflow, so
adding a Completed tab or a resolution-date column requires no code change —
`RawMissedParkingRow` and `RawHotCarRow` already accept those columns.

---

## Notes

- Filters are URL-synced, so every filtered view is linkable and "click a KPI →
  land on the filtered table" is a plain navigation.
- `MockDataSource` simulates latency and persists resolutions across refetches, so
  loading, error, and mutation paths are exercised in development. Set
  `FAILURE_RATE` above 0 to exercise the error state.
- Mock data is seeded, so figures are stable across reloads and screenshots stay
  comparable.
- Optimized for 1280–1440px; responsive down to mobile.
