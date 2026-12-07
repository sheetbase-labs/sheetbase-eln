---
title: Plates and instruments
description: Plate runs, assay setup, reader files, liquid handling and instruments.
search:
  tags:
    - plate-assays
    - plate-runs
    - instrument-setup
    - source-removal
---

# Plates and instruments

A plate run belongs to an experiment, appears in its notebook as a live block,
and carries the reader data, layout and analysis for that run. Instrument setup
covers robots, connectors, parsers and bookable resources.

## Invariants

- A plate run reads a specific reader export and a plate layout. The layout is
  not inferred from well values alone.
- Control columns and well roles are explicit. A remembered design supplies
  defaults; it does not silently overwrite a changed layout.
- A plate map or heatmap is a picture of positions, not a scientific table. It
  may opt out of the shared Table check with a reason.
- A worklist is a transfer list with volumes and destinations; it does not run
  the instrument by itself.
- Instrument connectors are generic. A vendor-specific parser is an
  implementation, not the integration architecture.

## Where the code is

- `src/features/plate-assays/` — setups, designs, QC and worklists.
- `src/features/plate-runs/` — runs in experiments and notebook blocks.
- `src/features/instrument-setup/` — robot jobs, connectors, parsers.
- `src/features/source-removal/` — retire a parser version, delete a parser or a connector.
- `src/lib/plate-*`, `src/lib/instrument-*`, `plugins/`.
- API reference: `docs/api/plate-map-api.md`,
  `docs/api/plate-runs-in-experiments-api.md`, `docs/api/instrument-data-api.md`, `docs/api/robots-api.md`,
  `docs/api/source-removal-api.md`.

## Tests

- `src/lib/plate-file.test.ts`, `plate-assay-setup.test.ts`.
- `tests/db/` for plate runs and instrument records.
- Browser plate and instrument journeys.

## Read next

- [Datasets](datasets.md) for the stored readings.
- [Experiments](experiments.md) for the run's container.
