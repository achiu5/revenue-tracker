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
| Balance area + flow bars, two stacked panels | The balance is a *stock* (~$1,000), daily flows are a *flow* (~$60). One axis squashes the flows; a second y-axis would let the two be scaled independently, which is how these charts mislead. Two panels, shared x. |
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
