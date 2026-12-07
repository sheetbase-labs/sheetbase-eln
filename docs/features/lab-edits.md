---
title: Lab edits
description: Changing instruments, rooms, hoods, benches and repeating schedules after they are made.
search:
  tags:
    - lab-edits
---

# Lab edits

Things set up once in the lab can be changed later, by people, the assistant,
the API and pipelines alike.

## Invariants

- Omitting a field keeps it; an empty string clears an optional text field.
- An instrument's serial number stays unique in the workspace.
- Rooms, hoods and benches are archived, not deleted, so past bookings keep
  their place. Instruments are retired from the instrument page instead.
- Only the person who set up a repeat can change how it repeats. Upcoming
  bookings are cancelled and made again to the new pattern; past ones stay.

## Where the code is

- `src/features/lab-edits/` — operations, assistant cards and events.
- `src/components/instruments/edit-instrument-dialog.tsx`,
  `src/components/settings/lab-spaces-panel.tsx`,
  `src/components/recurring/repeat-edit-dialog.tsx`.
- API reference: `docs/api/lab-edits-api.md`.

## Tests

- `src/features/lab-edits/` and the integration coverage tests.
