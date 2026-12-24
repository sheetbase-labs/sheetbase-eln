import type { z } from 'zod'

import { VALID_SCOPES } from '../api-credential-scopes'
import { CELL_DISPLAY_KINDS, CELL_DISPLAY_TONES } from './cell-display'
import {
  BARCODE_DIMENSIONS,
  EXTENSION_ENCODINGS,
  EXTENSION_FILE_EXTENSION_RE,
  EXTENSION_HOST_RE,
  EXTENSION_MIME_RE,
  EXTENSION_RECORD_TYPE_RE,
  MAX_CONNECTOR_SETTINGS,
  MAX_LIST_ITEMS,
  MAX_TABLE_INPUTS,
  RECORD_HOOK_TIMING,
  RECORD_HOOK_WHEN,
} from './data-points'
import {
  EXTENSION_ENTRY_RE,
  EXTENSION_FIELD_NAME_RE,
  EXTENSION_FIELD_TYPES,
  EXTENSION_ID_RE,
  EXTENSION_PLACES,
  EXTENSION_CHART_TYPES,
  MAX_EXTENSION_DECLARATIONS,
  MAX_EXTENSION_FIELDS,
  MAX_OPERATION_SETTINGS,
} from './points'
import type { ExtensionRunnerPoint } from './points'
import { EXTENSION_BLOCK_TYPE_RE, MAX_KNOWLEDGE_CHARS } from './places'
import { EXTENSION_COLUMN_VALUE_TYPES, PLUGIN_UI_ENTRY_RE } from './hooks'
import { EXTENSION_ID_PATTERN } from './manifest'

type Schema = z.core.JSONSchema.JSONSchema

const source = (re: RegExp) => re.source

const id: Schema = { type: 'string', pattern: source(EXTENSION_ID_RE) }
const title: Schema = { type: 'string', minLength: 1, maxLength: 120 }
const description: Schema = { type: 'string', minLength: 1, maxLength: 600 }

const run: Schema = {
  type: 'string',
  pattern: source(EXTENSION_ENTRY_RE),
  description:
    'A function written module:function, such as ops:viability: a Python function in python/, or, when the plugin has a remote address, the name your address is asked to run.',
}

const uiEntry: Schema = {
  type: 'string',
  pattern: source(PLUGIN_UI_ENTRY_RE),
  description: 'An HTML entry file inside ui/, such as ui/map.html.',
}

const strings = (extra: Schema = {}): Schema => ({
  type: 'array',
  items: { type: 'string', ...extra },
  maxItems: MAX_LIST_ITEMS,
})

const field: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'type', 'required'],
  properties: {
    name: { type: 'string', pattern: source(EXTENSION_FIELD_NAME_RE) },
    type: { enum: [...EXTENSION_FIELD_TYPES] },
    required: { type: 'boolean' },
    description: { type: 'string', minLength: 1, maxLength: 300 },
    label: { type: 'string', minLength: 1, maxLength: 80 },
    unit: { type: 'string', minLength: 1, maxLength: 24 },
  },
}

const fields: Schema = {
  type: 'array',
  items: field,
  maxItems: MAX_EXTENSION_FIELDS,
}

const setting: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'label', 'secret', 'required'],
  properties: {
    name: { type: 'string', pattern: source(EXTENSION_FIELD_NAME_RE) },
    label: { type: 'string', minLength: 1 },
    secret: { type: 'boolean' },
    required: { type: 'boolean' },
  },
}

const settings = (max: number): Schema => ({
  type: 'array',
  items: setting,
  maxItems: max,
})

const hosts: Schema = {
  type: 'array',
  items: { type: 'string', pattern: source(EXTENSION_HOST_RE) },
  description: 'Hosts this part may reach, written as plain host names.',
}

const fileExtensions: Schema = strings({
  pattern: source(EXTENSION_FILE_EXTENSION_RE),
})

const encoding: Schema = { enum: [...EXTENSION_ENCODINGS] }

const models: Schema = strings({ pattern: '^[a-z][a-z0-9_-]{0,63}$' })

const display: Schema = {
  type: 'object',
  required: ['kind'],
  properties: {
    kind: { enum: [...CELL_DISPLAY_KINDS] },
    tone: { enum: [...CELL_DISPLAY_TONES] },
  },
  description:
    'How a value looks: text, number, badge, bar, sparkline or svg. Data only; no code runs in a cell.',
}

/** Properties every declaration has, then what is particular to each point. */
function entry(
  required: string[],
  properties: Record<string, Schema>,
  extra: Schema = {},
): Schema {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'title', ...required],
    properties: { id, title, ...properties },
    ...extra,
  }
}

const withDescription = { description }

const ENTRIES: Record<ExtensionRunnerPoint, Schema> = {
  operations: entry(['description', 'access', 'inputs', 'outputs', 'run'], {
    ...withDescription,
    access: { enum: ['read', 'write'] },
    inputs: fields,
    outputs: fields,
    settings: settings(MAX_OPERATION_SETTINGS),
    run,
  }),
  'analysis-kinds': entry(['inputs', 'run', 'result'], {
    ...withDescription,
    inputs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'label', 'type', 'required'],
        properties: {
          name: { type: 'string', pattern: source(EXTENSION_FIELD_NAME_RE) },
          label: { type: 'string' },
          type: { enum: ['number', 'category'] },
          required: { type: 'boolean' },
        },
      },
    },
    run,
    result: {
      type: 'object',
      required: ['columns'],
      properties: {
        columns: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['name', 'type'],
            properties: {
              name: {
                type: 'string',
                pattern: source(EXTENSION_FIELD_NAME_RE),
              },
              type: { enum: ['number', 'text'] },
            },
          },
        },
        chart: {
          type: 'object',
          required: ['type', 'y'],
          properties: {
            type: { enum: [...EXTENSION_CHART_TYPES] },
            x: { type: 'string' },
            y: { type: 'string' },
            group: { type: 'string' },
          },
        },
      },
    },
  }),
  'pipeline-steps': entry(['tables', 'parameters', 'result', 'run'], {
    ...withDescription,
    tables: {
      type: 'array',
      maxItems: MAX_TABLE_INPUTS,
      items: {
        type: 'object',
        required: ['name', 'label', 'required'],
        properties: {
          name: { type: 'string', pattern: source(EXTENSION_FIELD_NAME_RE) },
          label: { type: 'string' },
          required: { type: 'boolean' },
        },
      },
    },
    parameters: fields,
    result: {
      type: 'object',
      required: ['columns'],
      properties: {
        columns: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['name', 'type'],
            properties: {
              name: {
                type: 'string',
                pattern: source(EXTENSION_FIELD_NAME_RE),
              },
              type: { enum: ['number', 'text'] },
            },
          },
        },
      },
    },
    run,
  }),
  calculators: entry(['description', 'inputs', 'outputs', 'run'], {
    ...withDescription,
    inputs: fields,
    outputs: fields,
    run,
  }),
  checks: entry(['description', 'inputs', 'run'], {
    ...withDescription,
    inputs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'label', 'type', 'required'],
        properties: {
          name: { type: 'string', pattern: source(EXTENSION_FIELD_NAME_RE) },
          label: { type: 'string' },
          type: { enum: ['number', 'category'] },
          required: { type: 'boolean' },
        },
      },
    },
    run,
  }),
  'search-providers': entry(['description', 'types', 'run'], {
    ...withDescription,
    types: strings({ pattern: source(EXTENSION_RECORD_TYPE_RE) }),
    indexed: { type: 'boolean' },
    run,
  }),
  connectors: entry(
    ['description', 'hosts', 'settings', 'parameters', 'run', 'parse'],
    {
      ...withDescription,
      hosts,
      settings: settings(MAX_CONNECTOR_SETTINGS),
      parameters: fields,
      run,
      parse: run,
    },
  ),
  publishers: entry(
    ['description', 'hosts', 'settings', 'parameters', 'run', 'parse'],
    {
      ...withDescription,
      hosts,
      settings: settings(MAX_CONNECTOR_SETTINGS),
      parameters: fields,
      run,
      parse: run,
    },
  ),
  'notification-channels': entry(
    ['description', 'hosts', 'settings', 'destination', 'run'],
    {
      ...withDescription,
      hosts,
      settings: settings(MAX_CONNECTOR_SETTINGS),
      destination: {
        type: 'object',
        required: ['label'],
        properties: { label: { type: 'string' }, hint: { type: 'string' } },
      },
      run,
      parse: run,
    },
  ),
  importers: entry(['description', 'extensions', 'encoding', 'run'], {
    ...withDescription,
    extensions: fileExtensions,
    encoding,
    run,
  }),
  exporters: entry(
    ['description', 'extension', 'mime', 'encoding', 'parameters', 'run'],
    {
      ...withDescription,
      extension: {
        type: 'string',
        pattern: source(EXTENSION_FILE_EXTENSION_RE),
      },
      mime: { type: 'string', pattern: source(EXTENSION_MIME_RE) },
      encoding,
      parameters: fields,
      run,
    },
  ),
  previews: entry(['description', 'extensions', 'encoding', 'run'], {
    ...withDescription,
    extensions: fileExtensions,
    encoding,
    run,
  }),
  'sameness-keys': entry(['description', 'fields', 'run'], {
    ...withDescription,
    fields,
    run,
  }),
  'event-hooks': entry(['description', 'events', 'run'], {
    ...withDescription,
    events: strings(),
    run,
  }),
  'record-hooks': entry(['description', 'when', 'timing', 'run'], {
    ...withDescription,
    when: { type: 'array', items: { enum: [...RECORD_HOOK_WHEN] } },
    timing: { enum: [...RECORD_HOOK_TIMING] },
    kinds: strings({ pattern: source(EXTENSION_RECORD_TYPE_RE) }),
    statuses: strings(),
    file: encoding,
    run,
  }),
  'instrument-parsers': entry(
    ['description', 'extensions', 'encoding', 'run'],
    {
      ...withDescription,
      extensions: fileExtensions,
      encoding,
      instrument: { type: 'string' },
      contains: strings(),
      run,
    },
  ),
  'label-formats': entry(['description', 'kinds', 'run'], {
    ...withDescription,
    kinds: strings({ pattern: source(EXTENSION_RECORD_TYPE_RE) }),
    run,
  }),
  'barcode-formats': entry(['description', 'shape', 'run'], {
    ...withDescription,
    // The manifest calls it `shape`; the app stores it as a dimension.
    ...Object.fromEntries([['shape', { enum: [...BARCODE_DIMENSIONS] }]]),
    run,
    parse: run,
  }),
  'storage-rules': entry(['description', 'run'], { ...withDescription, run }),
  blocks: entry(['description'], {
    ...withDescription,
    icon: { type: 'string' },
    screen: run,
    ui: uiEntry,
  }),
  panels: entry([], {
    models,
    screen: run,
    ui: uiEntry,
  }),
  'table-cells': entry(['appliesTo'], {
    appliesTo: {
      type: 'object',
      properties: {
        fieldTypes: strings(),
        models,
        fields: strings(),
        pluginTypes: strings(),
      },
    },
    display,
    render: uiEntry,
  }),
  columns: entry(['value', 'run'], {
    description,
    models,
    value: { enum: [...EXTENSION_COLUMN_VALUE_TYPES] },
    display,
    run,
    inputs: strings(),
    actions: {
      type: 'array',
      items: entry(['run'], { run }),
    },
  }),
  'row-actions': entry(['description', 'selection', 'run'], {
    ...withDescription,
    models,
    selection: { enum: ['one', 'many'] },
    run,
    inputs: strings(),
  }),
  'field-types': entry(['base'], {
    description,
    base: { enum: ['text', 'integer', 'decimal'] },
    pattern: { type: 'string' },
    patternMessage: { type: 'string' },
    minLength: { type: 'integer', minimum: 0 },
    maxLength: { type: 'integer', minimum: 0 },
    min: { type: 'number' },
    max: { type: 'number' },
    placeholder: { type: 'string' },
    display,
    input: uiEntry,
  }),
  pages: entry(['ui'], { description, icon: { type: 'string' }, ui: uiEntry }),
  'settings-pages': entry(['ui'], {
    description,
    icon: { type: 'string' },
    ui: uiEntry,
  }),
  'dashboard-widgets': entry(['ui'], {
    description,
    icon: { type: 'string' },
    ui: uiEntry,
    size: { enum: ['normal', 'wide'] },
  }),
  'report-sections': entry(['ui'], {
    description,
    icon: { type: 'string' },
    ui: uiEntry,
  }),
  'record-actions': entry(['description', 'run'], {
    ...withDescription,
    icon: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,39}$' },
    kinds: strings({ pattern: '^[a-z][a-z0-9_-]{0,63}$' }),
    run,
  }),
  'block-actions': entry(['description', 'run'], {
    ...withDescription,
    icon: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,39}$' },
    blocks: strings({ pattern: source(EXTENSION_BLOCK_TYPE_RE) }),
    run,
  }),
  'slash-commands': entry(['description', 'run'], {
    ...withDescription,
    icon: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,39}$' },
    keywords: strings({ pattern: '^[a-z0-9][a-z0-9 -]{0,29}$' }),
    run,
  }),
  'assistant-knowledge': entry(['description', 'text'], {
    ...withDescription,
    text: {
      type: 'string',
      minLength: 1,
      maxLength: MAX_KNOWLEDGE_CHARS,
      description:
        'What the assistant is told: advice and facts about your lab. It never gives the assistant more it may do.',
    },
    kinds: strings({ pattern: '^[a-z][a-z0-9_-]{0,63}$' }),
  }),
}

/** What each point is, in one line, for hover text and the generated reference. */
export const POINT_SUMMARIES: Record<ExtensionRunnerPoint, string> = {
  operations:
    'Something the plugin can do: named inputs in, named outputs back.',
  'analysis-kinds': 'A Python analysis with a declared result shape.',
  'pipeline-steps': 'Combines or reshapes tables in a pipeline.',
  calculators: 'A read-only operation shown as a form on the bench calculator.',
  checks: 'Reads a table and answers pass, warn or fail.',
  'search-providers': 'Finds records the built-in search cannot.',
  connectors: 'Pulls data in from a host the plugin declared.',
  publishers: 'Sends a table to another system.',
  'notification-channels': 'Another way for a notification to reach a person.',
  importers: 'Reads a file type Sheetbase does not, into a table.',
  exporters: 'Writes a dataset as a file type Sheetbase does not.',
  previews: 'Shows what is inside a file.',
  'sameness-keys':
    'Turns an entry into a key; the same key means the same thing.',
  'event-hooks':
    'Reacts to an event with notes, summaries, flags, changes, stored data or app actions.',
  'record-hooks':
    'Checks, fills in or follows up a save, edit, status change or upload.',
  'instrument-parsers': "Reads an instrument's own file into a table.",
  'label-formats': "Lays out a label's text lines.",
  'barcode-formats': 'Draws a code as bars or a grid.',
  'storage-rules': 'Allows, warns about or refuses moving a sample somewhere.',
  blocks: 'A notebook block drawn by a Python screen or the plugin’s own page.',
  panels: 'A tab on record pages.',
  'table-cells': 'How a value is drawn in a table.',
  columns: 'A computed column with entries in its header menu.',
  'row-actions': 'An action for the chosen rows.',
  'field-types':
    'A type for a model field, with rules enforced on every write.',
  pages:
    'A page under Plugins in the sidebar, written in TypeScript or JavaScript.',
  'settings-pages': 'A page in Settings for admins.',
  'dashboard-widgets': 'A card on Home.',
  'report-sections': 'A section a person adds to a report.',
  'record-actions':
    'A button in the ⋯ menu of a record page, for every kind of record or the kinds you name.',
  'block-actions': 'An action in a notebook block’s menu.',
  'slash-commands':
    'A command in the notebook’s / menu, which can put text into the page.',
  'assistant-knowledge':
    'A note the assistant reads: how your lab names and does things. Advice only.',
}

/** The Python function each point calls, as the reference shows it. */
export const POINT_FUNCTIONS: Record<ExtensionRunnerPoint, string> = {
  operations: 'fn(input) -> dict',
  'analysis-kinds': 'fn(rows) -> rows or DataFrame',
  'pipeline-steps': 'fn(tables, settings) -> DataFrame',
  calculators: 'fn(input) -> dict',
  checks: 'fn(df) -> {status, message}',
  'search-providers': 'fn({query, documents}) -> {hits}',
  connectors:
    'run(input) -> {requests}; parse({responses, parameters}) -> rows',
  publishers:
    'run(input) -> {requests}; parse({responses, parameters}) -> {message, link}',
  'notification-channels':
    'run({notification, destination, settings}) -> {requests}; optional parse',
  importers: 'fn(content, filename) -> rows',
  exporters: 'fn(rows, options) -> str or bytes',
  previews: 'fn(content, filename) -> {kind, ...}',
  'sameness-keys': 'fn(values) -> {key}',
  'event-hooks': 'fn({event, record}) -> after answer',
  'record-hooks':
    'fn({when, timing, record, previous, changed, changes, file}) -> answer',
  'instrument-parsers': 'fn(content, filename) -> rows',
  'label-formats': 'fn({record, kinds}) -> {lines}',
  'barcode-formats': 'fn({value}) -> {modules} or {grid}; optional parse',
  'storage-rules': 'fn({sample, to, from}) -> {status, message}',
  blocks: 'screen(payload) -> ui.screen(...)',
  panels: 'screen(payload) -> ui.screen(...)',
  'table-cells': 'no function: data only, or a ui/ renderer',
  columns:
    'fn(rows) -> one value per row; actions fn({rows}) -> {notice, view, download}',
  'row-actions': 'fn({rows}) -> {notice, view, download}',
  'field-types': 'no function: rules the database enforces',
  pages: 'a ui/ page, TypeScript or JavaScript',
  'settings-pages': 'a ui/ page, TypeScript or JavaScript',
  'dashboard-widgets': 'a ui/ page, TypeScript or JavaScript',
  'report-sections': 'a ui/ page, TypeScript or JavaScript',
  'record-actions': 'fn({record}) -> {notice, view, download}',
  'block-actions': 'fn({record, block}) -> {notice, view, download}',
  'slash-commands': 'fn({record, query}) -> {insert, notice, view, download}',
  'assistant-knowledge': 'no function: text the assistant reads',
}

const example: Schema = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['operation', 'input'],
      properties: {
        operation: { type: 'string' },
        input: { type: 'object' },
        output: {},
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['point', 'id', 'input'],
      properties: {
        point: { enum: [...EXTENSION_PLACES] },
        id: { type: 'string' },
        input: {},
        expect: {},
        expectProblems: {
          type: 'boolean',
          description:
            'The example is meant to be refused: it passes when the plugin reports a problem.',
        },
        responses: {
          type: 'array',
          description:
            'Fake answers from the outside service, for connectors, publishers and channels: { url, status, text or json }.',
        },
        host: {
          type: 'object',
          description:
            'Fake answers for host_call, by tool name, used when the example runs on your machine.',
        },
      },
    },
  ],
}

export function buildPluginJsonSchema(): Schema {
  const provides: Record<string, Schema> = {}

  for (const point of EXTENSION_PLACES)
    provides[point] = {
      type: 'array',
      description: POINT_SUMMARIES[point],
      maxItems: MAX_EXTENSION_DECLARATIONS,
      items: ENTRIES[point],
    }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://sheetbase.dev/plugin.schema.json',
    title: 'Sheetbase plugin.json',
    description:
      'The manifest at the root of a plugin package. Generated from the app’s own checks; do not edit.',
    type: 'object',
    additionalProperties: false,
    required: ['id', 'name', 'version', 'description', 'provides'],
    properties: {
      $schema: { type: 'string' },
      id: {
        type: 'string',
        pattern: source(EXTENSION_ID_PATTERN),
        description: 'A namespaced identity such as acme.cell-count.',
      },
      name: { type: 'string', minLength: 1, maxLength: 200 },
      version: {
        type: 'string',
        pattern:
          '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?$',
        description: 'Semantic version, such as 1.2.3.',
      },
      description: { type: 'string', minLength: 1, maxLength: 600 },
      author: { type: 'string' },
      icon: {
        type: 'string',
        pattern: '^[a-zA-Z][a-zA-Z0-9]{0,39}$',
        description:
          'An icon from the app’s set, by name, such as flask, dna, chart or plug. Shown beside the plugin in Settings; a puzzle piece when left out or unknown.',
      },
      compatibleWith: {
        type: 'string',
        description: 'A Sheetbase version range, such as >=1.0.0.',
      },
      permissions: {
        type: 'array',
        items: { enum: [...VALID_SCOPES] },
        description:
          'Scopes the plugin may use when it calls app tools. See the reference for the scope each tool needs.',
      },
      provides: {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: provides,
      },
      examples: { type: 'array', maxItems: 50, items: example },
      python: {
        type: 'object',
        additionalProperties: false,
        properties: {
          requirements: {
            type: 'array',
            items: { type: 'string' },
            description: 'pip requirement lines.',
          },
          network: {
            type: 'array',
            items: { type: 'string' },
            description: 'Hosts the Python may reach, exact or *.example.org.',
          },
        },
      },
      remote: {
        type: 'object',
        additionalProperties: false,
        required: ['url'],
        description:
          'Run the plugin at an address you host, in any language, instead of in the Python sandbox. An administrator approves the address when the plugin is installed. Sheetbase signs every request. A plugin has python/ or remote, not both.',
        properties: {
          url: {
            type: 'string',
            maxLength: 500,
            description:
              'Where your service answers, such as https://tools.example.org/sheetbase. https:// on the internet; http:// only on a private network (an administrator has to allow a private address).',
          },
        },
      },
    },
  }
}
