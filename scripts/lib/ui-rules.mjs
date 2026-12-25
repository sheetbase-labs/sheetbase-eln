// The rules behind `scripts/check-ui.mjs`: what counts as hand-rolled UI, and
// the shared piece to use instead. Plain JavaScript so the editor hook and the
// pre-commit hook start in well under a second.
//
// Each rule carries `pastCases`: real code that slipped through before. The
// test in src/lib/shared-components-guard.test.ts proves every rule flags its
// past cases, so a rule can't quietly stop working.

/** Files that own a shared piece. Structural rules skip them. */
export const SHARED = [
  'src/components/ui/',
  'src/components/reui/',
  'src/stories/',
  // Pages that show the raw parts on purpose.
  'src/routes/foundations.tsx',
  'src/routes/-sheetbase-components-page.tsx',
]

/** Files that own a page shell, so they may draw a header and a page title. */
export const SHELLS = [
  'src/components/inventory/list.tsx',
  'src/components/settings/settings-page.tsx',
  'src/components/record-page/',
  'src/components/shell/',
  'src/components/workspace/',
]

/** The shared pieces, by what you need. docs/ui-components.md is generated from this. */
export const INDEX = [
  ['The top of a list page', 'ListHeader', 'src/components/inventory/list.tsx'],
  [
    'Search, filter, sort and group above a list',
    'ListToolbar',
    'src/components/inventory/list.tsx',
  ],
  [
    'The count and "show all" under a list',
    'ListFooter',
    'src/components/inventory/list.tsx',
  ],
  [
    'The top of a record or tool page',
    'PageHeader',
    'src/components/ui/layout.tsx',
  ],
  [
    'A record of any kind (experiment, sample, ...)',
    'RecordPage',
    'src/components/record-page/record-page.tsx',
  ],
  [
    'The top of a settings page',
    'SettingsHeader',
    'src/components/settings/settings-page.tsx',
  ],
  ['A settings section with fields', 'Section', 'src/components/ui/layout.tsx'],
  [
    'The item picked in a settings list',
    'SettingsDetail',
    'src/components/settings/settings-detail.tsx',
  ],
  [
    'A heading inside a page',
    'SectionHeading',
    'src/components/ui/section-heading.tsx',
  ],
  ['A side panel', 'Inspector', 'src/components/ui/layout.tsx'],
  [
    'The top of a side panel that shows one item',
    'InspectorHeader',
    'src/components/ui/layout.tsx',
  ],
  [
    'A group inside a side panel',
    'InspectorSection',
    'src/components/ui/layout.tsx',
  ],
  [
    'Any box with a border around content',
    'Card',
    'src/components/ui/card.tsx',
  ],
  ['A box around a table', 'TableBox', 'src/components/ui/table.tsx'],
  ['A data table', 'Table', 'src/components/ui/table.tsx'],
  [
    'A filter or action bar that is not a list toolbar',
    'Toolbar',
    'src/components/ui/toolbar.tsx',
  ],
  [
    'Labels and values side by side',
    'DescriptionList',
    'src/components/ui/layout.tsx',
  ],
  [
    'A form field with its label and hint',
    'Field',
    'src/components/ui/input.tsx',
  ],
  [
    'A radio option, or a bordered checkbox option in a picker',
    'Choice',
    'src/components/ui/choice.tsx',
  ],
  [
    'A checkbox with its label (variant="plain" in forms and settings)',
    'ChoiceCheckbox',
    'src/components/ui/choice.tsx',
  ],
  [
    'Figures with their label above (QC, totals, fit statistics)',
    'StatList',
    'src/components/ui/stat-list.tsx',
  ],
  ['A slider for one value', 'Slider', 'src/components/ui/slider.tsx'],
  [
    'An on/off switch that saves at once (a plugin on or off)',
    'Switch',
    'src/components/ui/switch.tsx',
  ],
  [
    'A text box (size="sm" only on dense boards, beside sm buttons and selects)',
    'Input',
    'src/components/ui/input.tsx',
  ],
  ['Nothing to show yet', 'EmptyState', 'src/components/ui/empty-state.tsx'],
  [
    'A list that failed to load',
    'ListLoadError',
    'src/components/ui/list-load-error.tsx',
  ],
  ['A coloured callout or warning', 'Notice', 'src/components/ui/alert.tsx'],
  ['Loading placeholders', 'Skeleton', 'src/components/ui/skeleton.tsx'],
  [
    'Tabs, or a two- or three-way switch (variant="segment")',
    'Tabs',
    'src/components/ui/tabs.tsx',
  ],
  ['A status with its dot', 'Status', 'src/components/ui/status.tsx'],
  ['A toggle or removable filter pill', 'Chip', 'src/components/ui/chip.tsx'],
  [
    'A button, or an icon-only button',
    'Button',
    'src/components/ui/button.tsx',
  ],
  [
    'A link to a record, with peek',
    'ObjectLink',
    'src/components/ui/object-link.tsx',
  ],
  [
    'A ring turning around a control while something runs behind it',
    'ProgressRing',
    'src/components/ui/progress-ring.tsx',
  ],
  [
    'A floating box anchored to a control',
    'Popover',
    'src/components/ui/popover.tsx',
  ],
  ['A menu of actions', 'DropdownMenu', 'src/components/ui/dropdown-menu.tsx'],
  ['A modal, or a yes/no question', 'Dialog', 'src/components/ui/dialog.tsx'],
  [
    'A form for making something new',
    'CreateDialog',
    'src/components/ui/create-dialog.tsx',
  ],
  ['A date', 'DateField', 'src/components/ui/date-field.tsx'],
  [
    'A time, or a date with a time',
    'TimeField',
    'src/components/ui/time-field.tsx',
  ],
]

/** The type scale (src/styles.css). Anything else is off the scale. */
export const TYPE_SCALE =
  'text-title, text-section, text-doc, text-heading, text-prose, text-body, text-label, text-caption, text-micro, text-id'

// ---------------------------------------------------------------- parsing

/**
 * Every JSX opening tag in a file: its name, its line and its raw attribute
 * text. A small scanner rather than a regex, so braces and strings inside
 * attributes (arrow functions, cn(...) calls, `>` in a string) don't end the
 * tag early.
 */
function lineOf(text) {
  const starts = [0]

  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)

  return (index) => {
    let lo = 0
    let hi = starts.length - 1

    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1

      if (starts[mid] <= index) lo = mid
      else hi = mid - 1
    }

    return lo + 1
  }
}

export function openingTags(text) {
  const tags = []
  const line = lineOf(text)
  const re = /<([A-Za-z][\w.]*)(?=[\s/>])/g
  let match

  while ((match = re.exec(text))) {
    const before = text[match.index - 1]

    // `a < b`, generics like `useState<Foo>` and `Array<string>`.
    if (before && /[\w)\].'"`]/.test(before)) continue

    let i = match.index + match[0].length
    let depth = 0
    let quote = null

    for (; i < text.length; i++) {
      const c = text[i]

      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = null
        continue
      }

      if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
    }

    const attrs = text.slice(match.index + match[0].length, i)
    tags.push({ tag: match[1], attrs, line: line(match.index) })
  }

  return tags
}

/** The class tokens of a tag: every string literal in className-like props. */
export function classTokens(attrs) {
  const tokens = []
  const re = /\b(?:className|\w+ClassName)=(\{|"|')/g
  let match

  while ((match = re.exec(attrs))) {
    let value = ''

    if (match[1] === '"' || match[1] === "'") {
      const end = attrs.indexOf(match[1], re.lastIndex)

      value = attrs.slice(re.lastIndex, end)
    } else {
      let depth = 1
      let i = re.lastIndex

      for (; i < attrs.length && depth; i++) {
        if (attrs[i] === '{') depth++
        else if (attrs[i] === '}') depth--
      }

      const expr = attrs.slice(re.lastIndex, i - 1)

      for (const str of expr.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g))
        value += ` ${str[2].replace(/\$\{[^}]*\}/g, ' ')}`
    }

    tokens.push(...value.split(/\s+/).filter(Boolean))
  }

  return tokens
}

const bare = (token) => token.replace(/^(?:[\w-]+:)+/, '').replace(/^!/, '')

function attr(attrs, name) {
  const match = attrs.match(
    new RegExp(
      `\\b${name}=(?:"([^"]*)"|'([^']*)'|\\{\\s*['"\`]([^'"\`]*)['"\`]\\s*\\})`,
    ),
  )

  return match ? (match[1] ?? match[2] ?? match[3]) : undefined
}

// ---------------------------------------------------------------- rules

const isRawHtml = (tag) => /^[a-z]/.test(tag)

const INPUT_OK = new Set(['file', 'hidden', 'color'])

const CHOICE_TYPES = new Set([
  'checkbox',
  'radio',
  'date',
  'datetime-local',
  'time',
  'range',
])

function inputType(attrs) {
  const typed = attr(attrs, 'type')

  if (typed) return typed

  return /\btype=\{/.test(attrs) ? 'dynamic' : 'text'
}

const hasRound = (tokens) =>
  tokens.some((t) =>
    /^rounded(?:-(?:sm|md|lg|xl|2xl|3xl|card|\[[^\]]+\]))?$/.test(bare(t)),
  )

const hasFullBorder = (tokens) =>
  tokens.some((t) =>
    /^border(?:-(?:border|border-subtle|dashed|\w+-border))?$/.test(bare(t)),
  )

const hasPadding = (tokens) =>
  tokens.some((t) => /^p[xy]?-(?!0$)[\w.[\]]+$/.test(bare(t)))

const isControlSized = (tokens) =>
  tokens.some((t) => /^(?:h|size)-(?:\d|\[)/.test(bare(t)))

/** One rule per kind of hand-rolled UI. `scope` decides which files it reads. */
export const RULES = [
  // ---- form controls and widgets (the original twelve, now tag based)
  {
    id: 'select',
    use: 'Select or SearchableSelect',
    scope: 'structural',
    tag: ({ tag }) => tag === 'select',
    pastCases: ['<select className="rounded border" onChange={pick}>'],
  },
  {
    id: 'table',
    use: 'Table (ui/table)',
    scope: 'structural',
    tag: ({ tag }) => tag === 'table',
    pastCases: ['<table className="w-full text-sm"><thead>'],
  },
  {
    id: 'textarea',
    use: 'Textarea (ui/textarea)',
    scope: 'structural',
    tag: ({ tag }) => tag === 'textarea',
    pastCases: [
      '<textarea value={text} rows={5} className="w-full resize-y rounded-md border border-border bg-surface px-2 py-1.5" />',
    ],
  },
  {
    id: 'text-input',
    use: 'Input (ui/input)',
    scope: 'structural',
    tag: ({ tag, attrs }) => {
      if (tag !== 'input') return false

      const type = inputType(attrs)

      return !INPUT_OK.has(type) && !CHOICE_TYPES.has(type)
    },
    pastCases: [
      '<input value={summary} onChange={(e) => setSummary(e.target.value)} />',
    ],
  },
  {
    id: 'choice-input',
    use: 'Checkbox, RadioGroup, DateField, TimeField or Slider',
    scope: 'structural',
    tag: ({ tag, attrs }) =>
      tag === 'input' && CHOICE_TYPES.has(inputType(attrs)),
    pastCases: ['<input type="date" value={day} />'],
  },
  {
    id: 'button',
    use: 'Button, IconButton or Chip',
    scope: 'structural',
    tag: ({ tag, tokens }) =>
      tag === 'button' &&
      tokens.some((t) => bare(t).startsWith('rounded')) &&
      hasPadding(tokens) &&
      tokens.some((t) =>
        /^(border(?!-0)|bg-primary|bg-surface)/.test(bare(t)),
      ) &&
      !tokens.includes('bg-transparent'),
    pastCases: [
      '<button type="button" className="cursor-pointer rounded-full border border-border bg-surface px-2.5 py-0.5 text-label">',
    ],
  },
  {
    id: 'dialog',
    use: 'Dialog, ConfirmDialog or Popover',
    scope: 'structural',
    tag: ({ tag, attrs }) =>
      tag === 'dialog' ||
      /^(dialog|alertdialog)$/.test(attr(attrs, 'role') ?? ''),
    pastCases: [
      '<div role="dialog" aria-modal="true" className="fixed inset-0">',
    ],
  },
  {
    id: 'menu',
    use: 'DropdownMenu, Select or Command',
    scope: 'structural',
    tag: ({ attrs }) => /^(menu|listbox)$/.test(attr(attrs, 'role') ?? ''),
    pastCases: ['<ul role="listbox" className="absolute">'],
  },
  {
    id: 'tabs',
    use: 'Tabs or OverflowTabs',
    scope: 'structural',
    tag: ({ attrs }) => attr(attrs, 'role') === 'tablist',
    pastCases: ['<div role="tablist" className="flex gap-2">'],
  },
  {
    id: 'progress',
    use: 'Progress',
    scope: 'structural',
    tag: ({ attrs }) => attr(attrs, 'role') === 'progressbar',
    pastCases: ['<div role="progressbar" aria-valuenow={40}>'],
  },
  {
    id: 'browser-dialogs',
    use: 'ConfirmDialog or toast',
    scope: 'structural',
    text: () => /\bwindow\.(alert|confirm|prompt)\(/,
    pastCases: ['if (!window.confirm("Delete?")) return'],
  },
  {
    id: 'dates',
    use: 'formatDate, formatDay or formatTime (lib/format-date)',
    scope: 'structural',
    text: () => /\.toLocale(Date|Time)String\(/,
    pastCases: ['new Date(row.createdAt).toLocaleDateString()'],
  },

  // ---- layouts: the copies the first check could not see
  {
    id: 'page-header',
    use: 'PageHeader, ListHeader or SettingsHeader',
    why: 'A page draws its own header or page title. Copies drift: the Projects header sat 6px off every other list.',
    scope: 'pages',
    tag: ({ tag }) => tag === 'header' || tag === 'h1',
    pastCases: [
      // ProjectsHeader before PR 954 (src/components/projects/projects-header.tsx).
      `<header
      className={cn(
        'flex flex-col gap-1 border-b border-border bg-surface px-4 pt-3 md:px-6 md:pt-2',
        !hasProjects && 'pb-3',
      )}
    >`,
      '<h1 className="truncate font-heading text-[17px] font-semibold">',
      // The check-widths rule from PR 954, folded in here.
      '<h1 className="text-title md:sr-only">Schedule</h1>',
    ],
  },
  {
    id: 'section-heading',
    use: 'SectionHeading (or InspectorSection, Section, EmptyState)',
    why: 'Headings written by hand came in 89 styles.',
    scope: 'structural',
    tag: ({ tag }) => tag === 'h2' || tag === 'h3' || tag === 'h4',
    pastCases: [
      '<h2 className="mb-1.5 font-sans text-label font-semibold">',
      '<h3 className="pt-2 text-sm font-semibold">',
    ],
  },
  {
    id: 'card',
    use: 'Card (or TableBox around a table, Notice for a callout)',
    why: 'Boxes drawn by hand used 6 corner sizes and 15 paddings.',
    scope: 'structural',
    tag: ({ tag, tokens }) =>
      isRawHtml(tag) &&
      tag !== 'button' &&
      tag !== 'input' &&
      tag !== 'textarea' &&
      hasRound(tokens) &&
      hasFullBorder(tokens) &&
      hasPadding(tokens) &&
      !isControlSized(tokens) &&
      !tokens.some((t) => bare(t) === 'rounded-full'),
    pastCases: [
      '<div className="rounded-lg border bg-surface p-3">',
      '<section className="rounded-md border border-border px-3 py-2">',
    ],
  },
  {
    id: 'corner',
    use: 'Card, or a radius token (rounded-sm, rounded-md, rounded-card)',
    why: 'Corner sizes set by hand.',
    scope: 'structural',
    tag: ({ tokens }) =>
      tokens.some((t) =>
        /^rounded(?:-[trblse]{1,2})?-(?:xl|2xl|3xl|\[[^\]]+\])$/.test(bare(t)),
      ),
    pastCases: [
      '<div className="rounded-xl border p-6">',
      '<span className="rounded-[3px] px-1">',
    ],
  },
  {
    id: 'panel-heading',
    use: 'InspectorHeader in a flush Inspector',
    why: 'The same panel heading was copied into 8 side panels.',
    scope: 'structural',
    tag: ({ tokens }) =>
      ['border-b', 'px-4', 'pb-3', 'pt-3.5'].every((t) => tokens.includes(t)),
    pastCases: [
      '<div className="flex flex-col gap-1 border-b border-border px-4 pb-3 pt-3.5">',
    ],
  },
  {
    id: 'panel-width',
    use: 'Inspector size="default" or size="wide"',
    why: 'Panel widths were set by hand to 300, 320, 340 and 360px.',
    scope: 'structural',
    tag: ({ tag, tokens }) =>
      tag === 'Inspector' &&
      tokens.some((t) => /^(?:min-|max-)?w-/.test(bare(t))),
    pastCases: [
      '<Inspector aria-label="Summary" className="w-[320px] gap-0 p-0">',
    ],
  },
  {
    id: 'toolbar',
    use: 'ListToolbar, or Toolbar for any other filter or action bar',
    why: 'Toolbars copied by hand drift in spacing from the list toolbar.',
    scope: 'structural',
    // A clickable list row (a button or link) shares the spacing but is a row.
    tag: ({ tag, tokens }) =>
      tag !== 'button' &&
      tag !== 'a' &&
      tag !== 'Link' &&
      tokens.includes('border-b') &&
      tokens.includes('px-4') &&
      tokens.includes('md:px-6') &&
      tokens.some((t) => /^py-(1\.5|2|2\.5|3)$/.test(t)) &&
      tokens.includes('items-center'),
    pastCases: [
      '<div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 md:px-6">',
    ],
  },
  {
    id: 'type-scale',
    use: `a type token (${TYPE_SCALE})`,
    why: 'Sizes off the scale: text-xs, text-sm and px sizes looked lighter or larger than their neighbours.',
    scope: 'all',
    tag: ({ tokens }) =>
      tokens.some((t) =>
        /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[\d+(?:\.\d+)?(?:px|rem|em)\])$/.test(
          bare(t),
        ),
      ),
    pastCases: [
      '<p className="text-xs text-fg-muted">',
      '<span className="text-[11px]">',
    ],
  },
  {
    id: 'colour-names',
    use: 'the app colour names (text-fg, text-fg-muted, bg-surface, bg-surface-muted)',
    why: 'Old library colour names slip past the colour check.',
    scope: 'all',
    tag: ({ tokens }) =>
      tokens.some((t) =>
        /^(?:text-muted-foreground|text-foreground|text-card-foreground|bg-card|bg-muted|bg-background|border-input)(?:\/\d+)?$/.test(
          bare(t),
        ),
      ),
    pastCases: ['<p className="text-sm text-muted-foreground">'],
  },
  {
    id: 'form-label',
    use: 'Field for a form field, Choice for a checkbox or radio',
    why: 'Hand-written labels came out grey and small next to Field’s.',
    scope: 'structural',
    tag: ({ tag, tokens }) =>
      tag === 'label' &&
      tokens.length > 0 &&
      !tokens.every((t) => t === 'sr-only'),
    pastCases: [
      '<label className="flex flex-col gap-1 text-label text-fg-muted">',
    ],
  },
  {
    id: 'description-list',
    use: 'DescriptionList, or StatList for figures with the label above',
    why: 'Key-value lists by hand came in 31 styles.',
    scope: 'structural',
    tag: ({ tag }) => tag === 'dl',
    pastCases: [
      '<dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">',
    ],
  },
  {
    id: 'raw-link',
    use: 'Link from the router, or ObjectLink for a record',
    why: 'A plain link to an app page reloads the app instead of opening in a pane.',
    scope: 'structural',
    tag: ({ tag, attrs }) =>
      tag === 'a' &&
      /\bhref=(?:"\/(?!api\/)|\{\s*[`'"]\/(?!api\/))/.test(attrs),
    pastCases: ['<a href="/settings/workspace/integrations">'],
  },
  {
    id: 'record-link',
    use: 'ObjectLink (or objectLinkClass on a router Link that needs a search param)',
    why: 'Links to a record came in four looks.',
    scope: 'structural',
    tag: ({ tag, attrs }) =>
      tag === 'Link' &&
      /\bto=(?:"|\{\s*['"`])\/(?:experiments|samples|projects|materials|datasets|protocols|templates|instruments|shipments|analysis|reports)\/\$\w+["'`]/.test(
        attrs,
      ) &&
      /\bclassName="[^"]*(?:(?<![:\w-])text-link|(?<![:\w-])underline(?![-\w]))/.test(
        attrs,
      ),
    pastCases: [
      '<Link to="/samples/$sampleId" params={{ sampleId: id }} className="mono text-link">',
      '<Link to="/projects/$projectId" params={{ projectId }} className="underline">',
    ],
  },
  {
    id: 'segmented',
    use: 'Tabs variant="segment"',
    why: 'Switches were drawn three different ways.',
    scope: 'structural',
    tag: ({ tokens }) => tokens.includes('seg') || tokens.includes('pls-seg'),
    pastCases: ['<div className="seg" role="group" aria-label={label}>'],
  },
  {
    id: 'skeleton',
    use: 'Skeleton or TableSkeleton',
    why: 'Loading boxes drawn by hand.',
    scope: 'structural',
    tag: ({ tokens }) => tokens.some((t) => bare(t) === 'animate-pulse'),
    pastCases: [
      '<div className="h-24 animate-pulse rounded-lg border bg-card" />',
    ],
  },
  {
    id: 'load-error',
    use: 'ListLoadError (or Notice tone="bad" with an action)',
    why: 'Error blocks with a Try again button were built by hand.',
    scope: 'structural',
    file: (text) =>
      /common\.actions\.tryAgain/.test(text) &&
      !/<(ListLoadError|Notice|Banner|EmptyState|RecordUnavailable|NotFoundNotice)\b/.test(
        text,
      ),
    pastCases: [
      '<div role="alert"><h2 className="text-doc">{error}</h2><Button onClick={onRetry}>{t(\'common.actions.tryAgain\')}</Button></div>',
    ],
  },
  // ---- plugin screens: they draw HTML as text, so the rules read it as text.
  // The plugin kit (`sheetbase.ui`, the `table` cells) holds the app's pieces.
  {
    id: 'plugin-select',
    use: 'sheetbase.ui.select',
    why: 'A native select in a plugin screen does not match the app.',
    scope: 'plugin',
    text: () => /<select\b/,
    pastCases: [
      '<label class="field">Registry<select id="model"></select></label>',
    ],
  },
  {
    id: 'plugin-table',
    use: 'sheetbase.table (the app draws it)',
    why: 'A table a plugin draws itself has its own rows, padding and links.',
    scope: 'plugin',
    text: () => /<table\b/,
    pastCases: [
      'root.innerHTML = `<table class="rows"><tr><td>1</td></tr></table>`',
    ],
  },
  {
    id: 'plugin-button',
    use: 'sheetbase.ui.button',
    why: 'A bare button in a plugin screen does not match the app.',
    scope: 'plugin',
    text: () => /<button\b/,
    pastCases: ['<button type="button" id="draw">Draw a core</button>'],
  },
  {
    id: 'plugin-link',
    use: 'sheetbase.ui.link, or a link cell in sheetbase.table',
    why: 'A plain link in a plugin screen is a different blue and skips the peek.',
    scope: 'plugin',
    text: () => /<a\s[^>]*\bhref=/,
    pastCases: ['<a href="/records/${id}">${name}</a>'],
  },
  {
    id: 'css-kit',
    use: 'the shared components (Button, Input, Select, Status, Tabs)',
    why: 'A second set of buttons and inputs in a CSS file is invisible to every other rule.',
    scope: 'css',
    css: (text) =>
      /(^|[\s,}])\.(?:btn|input|select|seg|status|chip|card)\b[^{]*\{/m.test(
        text,
      ),
    pastCases: ['.pb-scope .btn {\n  height: 28px;\n}'],
  },
]

const STRUCTURAL_SKIP = (file) => SHARED.some((p) => file.startsWith(p))

const SHELL_SKIP = (file) =>
  STRUCTURAL_SKIP(file) || SHELLS.some((p) => file.startsWith(p))

// Signed-out pages and the separate client portal have their own frame.
const SIGNED_OUT = [
  'src/routes/sign-in.tsx',
  'src/routes/sign-in_.two-factor.tsx',
  'src/routes/accept-invitation.tsx',
  'src/routes/confirm-email-change.tsx',
  'src/routes/client-portal.tsx',
]

/** A plugin's screen source: `plugins/<name>/ui-src/*.ts` and the same in the SDK examples. */
export const isPluginScreen = (file) =>
  /^(?:plugins|sdks\/plugin-python\/examples)\/[^/]+\/ui-src\/[^/]+\.(?:ts|js)$/.test(
    file,
  )

export function ruleApplies(rule, file) {
  if (rule.scope === 'plugin') return isPluginScreen(file)

  if (isPluginScreen(file)) return false

  if (rule.scope === 'css')
    return file.endsWith('.css') && !file.endsWith('src/styles.css')

  if (!file.endsWith('.tsx') || /\.(test|stories)\.tsx$/.test(file))
    return false

  if (rule.scope === 'all') return !file.startsWith('src/stories/')

  if (rule.scope === 'pages')
    return !SHELL_SKIP(file) && !SIGNED_OUT.includes(file)

  return !STRUCTURAL_SKIP(file)
}

/** Every finding of one rule in one file's text, as `{ line }` entries. */
export function findings(rule, text) {
  if (rule.css) return rule.css(text) ? [{ line: 1 }] : []

  if (rule.file) return rule.file(text) ? [{ line: 1 }] : []

  if (rule.text) {
    const re = new RegExp(rule.text(text).source, 'g')

    return [...text.matchAll(re)].map((m) => ({
      line: text.slice(0, m.index).split('\n').length,
    }))
  }

  return openingTags(text)
    .filter((t) => rule.tag({ ...t, tokens: classTokens(t.attrs) }))
    .map((t) => ({ line: t.line }))
}
