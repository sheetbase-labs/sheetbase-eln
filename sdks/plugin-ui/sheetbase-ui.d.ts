/**
 * Types for the Sheetbase plugin UI SDK, `window.sheetbase`. Sheetbase adds
 * the SDK to your page when it serves it; this file only describes it, so your
 * TypeScript knows what is there.
 *
 * In a tsconfig: `"types": ["@sheetbase-labs/plugin-ui/types"]`, or a
 * `/// <reference path="…/sheetbase-ui.d.ts" />` line.
 */

type HostCapabilityName =
  | 'blocks.list'
  | 'blocks.insertBelow'
  | 'files.list'
  | 'files.read'
  | 'registry.models'
  | 'registry.findDuplicates'
  | 'registry.create'
  /** Any MCP tool by its name, such as `sheetbase.lab.act` or `sheetbase.canonical.read`. */
  | `sheetbase.${string}`

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

/** What a table cell renderer hands back for one cell. */
interface RenderedCell {
  key: number | string
  /** SVG markup. Sheetbase cleans it (no scripts, no external addresses). */
  svg?: string
  /** A `data:image/png;base64,…` (or jpeg, gif, webp) picture. */
  image?: string
  text?: string
  tone?: Tone
}

/** One cell of a table that Sheetbase draws for a screen. */
interface TableCellSpec {
  text?: string
  /** SVG markup. Sheetbase cleans it (no scripts, no external addresses). */
  svg?: string
  /** A `data:image/png;base64,…` (or jpeg, gif, webp) picture. */
  image?: string
  /** A same-site path, such as `/records/<id>`. The cell becomes a link. */
  href?: string
  /** 0 to 1: tints the cell with the app's accent, for a trend down a column. */
  shade?: number
  /** What the column sorts by when it is not the text: a number, or text. */
  sort?: number | string | null
  /** The app's status dot and label. */
  status?: { label: string; tone: StatusTone }
  /** The app's link to a record (with its peek). `kind` is `record`, `sample`, `experiment`, `project`... */
  link?: { kind: string; id: string; label?: string; mono?: boolean }
}

/** The dots the app draws for a status. */
type StatusTone =
  /** Not started: draft, planned, queued. */
  | 'draft'
  /** Active: being worked on or running. */
  | 'progress'
  /** Waiting on someone else. */
  | 'review'
  /** Needs attention: on hold, returned, due. */
  | 'warn'
  /** Done: approved, complete, healthy. */
  | 'ok'
  /** Problem: failed, rejected, overdue. */
  | 'bad'
  /** Ended: closed, archived, at rest. */
  | 'stored'
  /** No state. */
  | 'none'
  /** Kind markers, not states. */
  | 'analysis'
  | 'lab'
  /** Old name, drawn as `warn`. */
  | 'unplaced'

interface SelectOption {
  value: string
  label: string
}

/** The parts a screen draws itself, in the app's look (light and dark). */
interface SheetbaseKit {
  /** A dropdown. Read `.value`; change the list with `setOptions`. */
  select(options?: {
    options?: Array<SelectOption | string>
    value?: string
    label?: string
    disabled?: boolean
    onChange?: (value: string) => void
  }): HTMLElement & {
    value: string
    setOptions(list: Array<SelectOption | string>, keep?: boolean): void
  }
  /** A switch between two or three choices, all in view. Read `.value`. */
  segment(options: {
    options: Array<SelectOption | string>
    value?: string
    label?: string
    onChange?: (value: string) => void
  }): HTMLElement & { value: string }
  /** A label above a control. */
  field(label: string, control: HTMLElement): HTMLElement
  button(
    label: string,
    options?: { primary?: boolean; onClick?: (event: MouseEvent) => void },
  ): HTMLButtonElement
  /**
   * Turn `<span data-sb-button="Label" data-primary id="x" hidden></span>`
   * placeholders under `root` into buttons, keeping `id` and `hidden`.
   */
  buttons(root?: ParentNode): HTMLButtonElement[]
  /** A status with its dot. */
  status(label: string, tone: StatusTone): HTMLElement
  /** A link to a same-site path such as `/records/<id>`. */
  link(label: string, path: string, options?: { mono?: boolean }): HTMLAnchorElement
}

interface TableSpec {
  columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>
  rows: Array<{ id: string; cells: Record<string, TableCellSpec> }>
  /** The column the table starts sorted by. People can click a heading to sort. */
  sort?: { key: string; descending?: boolean }
  /** What to say when there are no rows. */
  empty?: string
}

interface SheetbaseUi {
  readonly version: 1
  /** Select, switch, button, status and link in the app's look. */
  readonly ui: SheetbaseKit
  /**
   * Called now (if Sheetbase has already sent them) and each time it sends new
   * context and state. `context` depends on where the screen is: a block gets
   * `{ recordId, blockId }`, a form field `{ value, field }`, a report section
   * `{ recordId, reportId, projectId }`, a page `{ page }`, a widget `{ widget }`.
   */
  onContext<C = Record<string, unknown>, S = unknown>(
    fn: (context: C, state: S | null) => void,
  ): void
  /** Run one of this plugin's operations as the person using the screen. A write asks them first. */
  call<Out = Record<string, unknown>>(
    operation: string,
    input?: Record<string, unknown>,
  ): Promise<Out>
  /**
   * `fetch` for this plugin's own operations: `/operations/<id>` with a JSON
   * body. Any other address is refused. The global `fetch` is the same door.
   */
  fetch(
    url: string,
    init?: { method?: string; body?: string },
  ): Promise<Response>
  /**
   * Ask Sheetbase to do something for this screen, as the person using it. The
   * plugin declares the matching `permissions` in plugin.json (`projects:read`
   * for `blocks.list`, `projects:write` for `blocks.insertBelow` and
   * `registry.create`, `files:read` for `files.list` and `files.read`,
   * `models:read` for `registry.models` and `registry.findDuplicates`). Any app
   * tool works by its name, such as `sheetbase.search`; `docs/plugin-reference.md`
   * in the developer kit says which scope each needs, and a tool that lists things
   * answers `{ result: [...] }`. A change
   * asks the person first. Rejects with an Error; `code` is `duplicate` when a
   * registry already holds the entry.
   */
  host<Out = unknown>(
    name: HostCapabilityName,
    input?: Record<string, unknown>,
  ): Promise<Out>
  /** Keep this data with the block (JSON). */
  setState(state: unknown): void
  notify(text: string, tone?: Tone): void
  resize(height: number): void
  /**
   * Show a table under this screen, drawn by Sheetbase with the app's own
   * table. Call it again to replace the rows; `table(null)` removes it.
   */
  table(spec: TableSpec | null): void
  /** A form field's screen: the field's new value. */
  setValue(value: string): void
  /** A report section's screen: what to freeze into the report. */
  setSection(section: { title: string; text: string }): void
  /** Go to a place in Sheetbase, such as `/experiments`. Same-site paths only. */
  navigate(path: string): void
  /**
   * A table cell renderer: `[{ key, value }]` in, `[{ key, svg | image | text, tone }]` out.
   */
  onRender(
    fn: (
      cells: Array<{ key: number | string; value: unknown }>,
      context: Record<string, unknown>,
    ) => RenderedCell[] | Promise<RenderedCell[]>,
  ): void
}

declare const sheetbase: SheetbaseUi
interface Window {
  sheetbase: SheetbaseUi
}
