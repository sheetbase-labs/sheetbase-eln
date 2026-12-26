---
title: Analysis
description: Saved analyses, charts, statistics, curve fitting and reports.
search:
  tags:
    - analysis-cards
    - results-analysis
    - reports
---

# Analysis

An analysis is a saved definition over a pinned Dataset Version, producing
charts and statistics. A report assembles sections and figures; it does not
invent a second result.

## Invariants

- `ChartSpec` is the canonical chart model. Live and frozen charts share one
  deterministic materialisation; a frozen figure pins its Dataset Version.
- Display sampling is not analysis sampling. A chart must not silently analyse a
  smaller population than it shows or claims.
- An analysis cites its definition and the pinned Dataset Version. A newer
  dataset does not change a frozen result.
- Statistics report the population and unit actually read. Do not infer
  significance or a biological conclusion from a descriptive summary.
- A report section embeds a canonical figure or table; it does not copy values
  into a parallel store.
- A section keeps what it shows (table, analysis result, compared rows) when it
  is filled, so a report never changes because an experiment did. The page offers
  the newer version; a person takes it.

## Where the code is

- `src/features/analysis-cards/` — assistant cards for analyses and charts.
- `src/features/results-analysis/` — curve fitting and group comparison.
- `src/components/reports/` — the report page: writing, results panel, downloads.
- `src/features/reports/` — assistant cards for reports.
- `src/lib/export/report-parts.ts` — what a section shows in PDF, Word and web copies.
- `src/lib/chart-spec*`, `src/lib/analysis-*`, `src/lib/visualisation-*`.
- API reference: `docs/api/chart-api.md`, `docs/api/results-analysis-api.md`.

## Tests

- `src/lib/chart-spec` and `src/lib/analysis-*` tests.
- `tests/db/` for frozen reconstruction and report sections.
- Browser analysis, notebook and export journeys.

## Read next

- [Datasets](datasets.md) for snapshots.
- [Notebook](notebook.md) for analysis blocks.
