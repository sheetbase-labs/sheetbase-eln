---
title: Publishing and ontology
description: Publishing repositories, publications and ontology links.
search:
  tags:
    - open-data
---

# Publishing and ontology

Publishing sends a chosen version to an external repository. Ontology links
connect model fields to shared terms.

## Invariants

- A publication names the exact version and repository it sends. It never
  publishes "the latest" implicitly.
- A publication attempt has a state: pending, published, failed or discarded.
  Retrying is explicit and keeps the attempt history.
- An ontology link is metadata on a model field; it does not change the stored
  type or unit.
- A repository configuration is workspace-scoped. A token cannot add or change
  one without the matching capability.
- Publishing is a human-authorised act for a token; agents may propose, not
  publish.

## Where the code is

- `src/features/open-data/` — ontology links and publishing cards.
- `src/lib/publishing*`, `src/lib/ontology*`.
- API reference: `docs/api/publishing-api.md`.

## Tests

- `tests/db/` for publication state and repository configuration.
- `src/lib/publishing` tests.
- Browser publishing and model-field journeys.

## Read next

- [Records](records.md) for model fields.
- [Security](../aspects/security.md) for the publication boundary.
