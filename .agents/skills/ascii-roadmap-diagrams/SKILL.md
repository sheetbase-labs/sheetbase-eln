---
name: ascii-roadmap-diagrams
description: Render a compact capability map or task roadmap from JSON with scripts/roadmap-diagram.mjs. Use for roadmap, workstream status, progress and phase diagrams.
---

# ASCII Roadmap Diagrams

Do not hand-draw the diagram and do not invent a percentage. Write the source
data as JSON and let the renderer align it:

```bash
node scripts/roadmap-diagram.mjs roadmap.json
```

A capability map gives each pillar a short name and rows with a grounded
`percent` (0–100); bars are ten cells. A task roadmap gives each workstream a
list of tasks with `id`, `title` and `status` (`done`, `next`, `partial`,
`planned`, `blocked`, `later`); a `partial` task also names `percent`, and bars
are twenty cells. The script refuses a percentage with no source and an unknown
status.

Put the output in a `text` fence. Follow it with a short interpretation only;
the diagram carries the structure. Recalculate the input from the current
source material each time.

Shape and examples: `scripts/roadmap-diagram.test.ts`.
