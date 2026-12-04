import { isUuid } from '#/lib/field-value-validation'

export function pgIdentifier(key: string): string {
  const snake = key
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()

  return /^[0-9]/.test(snake) ? `m_${snake}` : snake
}

export interface ReportingNames {
  viewName: (modelKey: string) => string | undefined
  columnName: (modelKey: string, fieldKey: string) => string | undefined
}

const BUILT_IN_VIEWS = new Map<string, string>([
  ['experiment', 'experiments'],
  ['sample', 'samples'],
  ['material', 'materials'],
  ['protocol_template', 'protocol_templates'],
  ['study', 'studies'],
  ['notebook_template', 'notebook_templates'],
  ['file', 'files'],
  ['report', 'reports'],
  ['project', 'projects'],
  ['instrument', 'instruments'],
])

export function reportingViewName(
  modelKey: string,
  names?: ReportingNames,
): string {
  const view =
    names?.viewName(modelKey) ??
    BUILT_IN_VIEWS.get(modelKey) ??
    pgIdentifier(modelKey)

  return view.includes('.') ? view : `data.${view}`
}

export function reportingColumnName(
  modelKey: string | null,
  fieldKey: string,
  names?: ReportingNames,
): string {
  return (
    (modelKey ? names?.columnName(modelKey, fieldKey) : undefined) ??
    pgIdentifier(fieldKey)
  )
}

export type DataAccessScope = 'list' | 'record' | 'model' | 'dataset'

export interface DataAccessHandle {
  scope: DataAccessScope

  label: string

  modelKey: string | null

  recordRef: string | null

  resource: string

  filters: string[]

  relation: string

  where: string[]
}

interface Surface {
  segment: string
  label: string
  singular: string
  modelKey: string
  resource: string

  kindFilter?: string

  refColumn: string
  relation?: string
}

const SURFACES: readonly Surface[] = [
  {
    segment: 'experiments',
    label: 'Experiments',
    singular: 'Experiment',
    modelKey: 'experiment',
    resource: 'records',
    kindFilter: 'experiment',
    refColumn: 'identifier',
  },
  {
    segment: 'samples',
    label: 'Samples',
    singular: 'Sample',
    modelKey: 'sample',
    resource: 'records',
    kindFilter: 'sample',
    refColumn: 'identifier',
  },
  {
    segment: 'materials',
    label: 'Materials',
    singular: 'Material',
    modelKey: 'material',
    resource: 'records',
    kindFilter: 'material',
    refColumn: 'identifier',
  },
  {
    segment: 'protocols',
    label: 'Protocols',
    singular: 'Protocol',
    modelKey: 'protocol_template',
    resource: 'records',
    kindFilter: 'protocol_template',
    refColumn: 'identifier',
  },
  {
    segment: 'projects',
    label: 'Projects',
    singular: 'Project',
    modelKey: 'project',
    resource: 'projects',
    refColumn: 'key',
  },
  {
    segment: 'instruments',
    label: 'Instruments',
    singular: 'Instrument',
    modelKey: 'instrument',
    resource: 'instruments',
    refColumn: 'identifier',
  },
  {
    segment: 'datasets',
    label: 'Datasets',
    singular: 'Dataset',
    modelKey: 'dataset',
    resource: 'datasets',
    refColumn: 'identifier',
  },
]

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function filtersFromSearch(search: URLSearchParams): string[] {
  const out: string[] = []

  for (const [name, value] of search) {
    if (!value) continue

    if (name === 'status' || name === 'project') {
      const column = name === 'project' ? 'project_id' : 'status'
      const values = value.split(',').filter(Boolean)
      out.push(
        values.length > 1
          ? `${column}=in.(${values.join(',')})`
          : `${column}=eq.${value}`,
      )
    } else if (name === 'q') {
      out.push(`title=ilike.*${value}*`)
    }
  }

  return out
}

const VIEW_COLUMNS = new Map<string, string | null>([
  ['identifier', 'display_id'],
  ['project_id', null],
])

function whereFromFilters(filters: string[], view: boolean): string[] {
  return filters.flatMap((filter) => {
    const match = /^([a-z_]+)=(eq|in|ilike)\.(.*)$/.exec(filter)

    if (!match) return []
    const [, rawColumn = '', op, rest] = match
    const column = view ? (VIEW_COLUMNS.get(rawColumn) ?? rawColumn) : rawColumn

    if (view && VIEW_COLUMNS.get(rawColumn) === null) return []

    if (op === 'eq') return [`${column} = ${sqlLiteral(rest)}`]

    if (op === 'ilike')
      return [`${column} ILIKE ${sqlLiteral(rest.replaceAll('*', '%'))}`]

    const values = rest
      .slice(1, -1)
      .split(',')
      .map((value) => sqlLiteral(value))

    return [`${column} IN (${values.join(', ')})`]
  })
}

function splitHref(href: string) {
  const [pathAndQuery = ''] = href.split('#')
  const [path = '', query = ''] = pathAndQuery.split('?')

  return {
    segments: path.split('/').filter(Boolean).map(decodeURIComponent),
    search: new URLSearchParams(query),
  }
}

export function resolveDataAccessHandle(
  href: string,
  names?: ReportingNames,
): DataAccessHandle | null {
  const { segments, search } = splitHref(href)
  const [segment, id] = segments

  if (!segment) return null

  if (segment === 'models') {
    if (!id) {
      return {
        scope: 'list',
        label: 'Models',
        modelKey: null,
        recordRef: null,
        resource: 'record_models',
        filters: [],
        relation: 'api.record_models',
        where: [],
      }
    }

    if (isUuid(id)) return null

    return {
      scope: 'model',
      label: 'Model',
      modelKey: id,
      recordRef: null,
      resource: 'records',
      filters: [`kind=eq.${id}`],
      relation: reportingViewName(id, names),
      where: [],
    }
  }

  if (segment === 'saved-searches') {
    return {
      scope: 'list',
      label: 'Saved searches',
      modelKey: null,
      recordRef: null,
      resource: 'saved_searches',
      filters: [],
      relation: 'api.saved_searches',
      where: [],
    }
  }

  if (segment === 'records' && id) {
    const column = isUuid(id) ? 'id' : 'identifier'

    return {
      scope: 'record',
      label: 'Record',
      modelKey: null,
      recordRef: id,
      resource: 'records',
      filters: [`${column}=eq.${id}`],
      relation: 'api.records',
      where: [`${column} = ${sqlLiteral(id)}`],
    }
  }

  const surface = SURFACES.find((entry) => entry.segment === segment)

  if (!surface || id === 'new') return null

  const view = surface.modelKey !== 'dataset'

  const relation = view
    ? reportingViewName(surface.modelKey, names)
    : `api.${surface.resource}`

  if (!id) {
    const filters = [
      ...(surface.kindFilter ? [`kind=eq.${surface.kindFilter}`] : []),
      ...filtersFromSearch(search),
    ]

    return {
      scope: 'list',
      label: surface.label,
      modelKey: surface.modelKey,
      recordRef: null,
      resource: surface.resource,
      filters,
      relation,
      where: whereFromFilters(
        filters.filter((filter) => !filter.startsWith('kind=')),
        view,
      ),
    }
  }

  const column = isUuid(id) ? 'id' : surface.refColumn
  const filter = `${column}=eq.${id}`

  return {
    scope: surface.segment === 'datasets' ? 'dataset' : 'record',
    label: surface.singular,
    modelKey: surface.modelKey,
    recordRef: id,
    resource: surface.resource,
    filters: [filter],
    relation,
    where: whereFromFilters([filter], view),
  }
}

export interface DataAccessSnippet {
  id: 'curl' | 'sdk' | 'python' | 'psycopg' | 'sql'
  label: string
  language: string
  code: string
}

export function apiRoute(handle: DataAccessHandle): string {
  const query = handle.filters.length ? `?${handle.filters.join('&')}` : ''

  return `/api/db/${handle.resource}${query}`
}

function sdkCall(
  handle: DataAccessHandle,
): { call: string; scope: string } | null {
  const [filter, ...extra] = handle.filters
  const match = filter ? /^([a-z_]+)=eq\.(.*)$/.exec(filter) : null
  const column = match?.[1]
  const value = match?.[2] ?? ''

  if (handle.resource === 'records') {
    if (match && !extra.length && column === 'kind')
      return {
        call: `client.records.list(kind="${value}", limit=50)`,
        scope: 'records:read',
      }

    if (match && !extra.length && column === 'id' && isUuid(value))
      return { call: `client.records.get("${value}")`, scope: 'records:read' }

    return filter
      ? null
      : { call: 'client.records.list(limit=50)', scope: 'records:read' }
  }

  if (handle.resource === 'projects' || handle.resource === 'datasets') {
    const scope = `${handle.resource}:read`

    if (!filter)
      return { call: `client.${handle.resource}.list(limit=50)`, scope }

    if (match && !extra.length && column === 'id' && isUuid(value))
      return { call: `client.${handle.resource}.get("${value}")`, scope }
  }

  return null
}

export function dataAccessSnippets(
  handle: DataAccessHandle,
  origin: string,
): DataAccessSnippet[] {
  const route = apiRoute(handle)
  const sdk = sdkCall(handle)
  const url = `${origin}${route}${route.includes('?') ? '&' : '?'}limit=50`

  const sql = [
    `SELECT *`,
    `FROM ${handle.relation}`,
    ...(handle.where.length ? [`WHERE ${handle.where.join('\n  AND ')}`] : []),
    'LIMIT 50;',
  ].join('\n')

  return [
    {
      id: 'curl',
      label: 'curl',
      language: 'shell',
      code: `curl --fail -G -H "Authorization: Bearer $SHEETBASE_TOKEN" \\\n  '${url}'`,
    },
    ...(sdk
      ? [
          {
            id: 'sdk' as const,
            label: 'Python SDK',
            language: 'python',
            code: [
              'import os',
              'from sheetbase import SheetbaseClient',
              '',
              'client = SheetbaseClient(',
              `    base_url="${origin}",`,
              '    credential=os.environ["SHEETBASE_TOKEN"],',
              `    scopes=["${sdk.scope}"],`,
              ')',
              `rows = ${sdk.call}`,
            ].join('\n'),
          },
        ]
      : []),
    {
      id: 'python',
      label: 'Python (requests)',
      language: 'python',
      code: [
        'import os, requests',
        '',
        'response = requests.get(',
        `    "${url}",`,
        '    headers={"Authorization": f"Bearer {os.environ[\'SHEETBASE_TOKEN\']}"},',
        ')',
        'response.raise_for_status()',
        'rows = response.json()',
      ].join('\n'),
    },
    {
      id: 'psycopg',
      label: 'Python (psycopg)',
      language: 'python',
      code: [
        'import os, psycopg',
        '',
        'with psycopg.connect(os.environ["SHEETBASE_SQL_URL"]) as conn:',
        '    rows = conn.execute(',
        '        """',
        ...sql.split('\n').map((line) => `        ${line}`),
        '        """',
        '    ).fetchall()',
      ].join('\n'),
    },
    { id: 'sql', label: 'SQL', language: 'sql', code: sql },
  ]
}

export function scientificTableHandle(table: {
  name: string
  resource_name: string
}): DataAccessHandle {
  return {
    scope: 'list',
    label: table.name,
    modelKey: null,
    recordRef: null,
    resource: table.resource_name,
    filters: [],
    relation: `api.${table.resource_name}`,
    where: [],
  }
}
