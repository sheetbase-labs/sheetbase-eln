---
title: Notebook
description: Narrative blocks, comments, files, templates and protocol import.
search:
  tags:
    - notebook
    - lab-files
    - template-versions
    - protocol-import
    - eln-import
---

# Notebook

The notebook is the scientific narrative: typed blocks, comments, attached
files, protocols and approval requests. It is the centre of the experiment, not
a view over the tables.

## Invariants

- A block has a type, a payload and a validator. The block type union, insert
  menu and validation come from `src/lib/blocks/declarations.ts`; do not add a
  type in one place only.
- A submitted revision is frozen. Editing a submitted notebook is an amendment,
  not a silent change.
- Files are attached through the canonical file platform; a block stores a
  reference, not a copy of the bytes.
- A template is reusable configuration. Starting or upgrading a notebook is
  explicit; an existing notebook does not silently follow a changed template.
- A live plate run or analysis block reads the canonical source; it does not
  keep a second copy of the result.

## Where the code is

- `src/features/notebook/` — comments, files, protocols, approval requests.
- `src/features/lab-files/` — files dropped into the assistant chat.
- `src/features/template-versions/` — versioned notebook templates.
- `src/features/protocol-import/` — protocols.io and other imports.
- `src/features/eln-import/` — notebooks from another ELN as `.eln` archives (see `docs/api/eln-import-api.md`).
- `src/lib/blocks/` — block declarations, validators and the insert catalogue.
- API reference: `docs/api/notebook-api.md`, `docs/api/template-api.md`.

## Tests

- `src/lib/blocks/` tests and the block registry parity test.
- `src/features/notebook/` tests.
- `tests/browser/journeys/notebook-keys.test.ts` and the phone notebook specs.

## Read next

- [Data and evidence](../aspects/data-and-evidence.md) for revisions.
- [Design](../aspects/design.md) before changing block chrome.
