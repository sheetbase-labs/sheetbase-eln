import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { ERROR_CATEGORIES } from '#/lib/errors'
import { buildExternalApiOpenApi } from '#/lib/public-api-openapi'
import { TOKEN_ERROR_CODES } from '#/lib/public-api-rpc-contracts'

const languageSupport = z.enum(['automatic', 'generic', 'resource'])

const supportDecision = {
  python: languageSupport,
  typescript: languageSupport,
}

/** `sdks/support-matrix.json`, decoded at the file boundary. */
const supportMatrix = z.object({
  contract: z.object({
    apiVersion: z.string(),
    basePath: z.string(),
    source: z.string(),
    tokenErrorCodes: z.array(z.string()),
    errorCategories: z.array(z.string()),
  }),
  token: z.array(
    z.object({ ...supportDecision, method: z.string(), path: z.string() }),
  ),
  tables: z.array(
    z.object({
      ...supportDecision,
      resource: z.string(),
      methods: z.array(z.string()),
    }),
  ),
  rpcs: z.array(
    z.object({ ...supportDecision, name: z.string(), resource: z.string() }),
  ),
})

const matrixPath = 'sdks/support-matrix.json'
const matrix = supportMatrix.parse(JSON.parse(readFileSync(matrixPath, 'utf8')))
const spec = buildExternalApiOpenApi()
const httpMethods = new Set(['get', 'head', 'post', 'patch', 'put', 'delete'])

function openApiOperations(): string[] {
  return Object.entries(spec.paths)
    .flatMap(([path, pathItem]) =>
      Object.keys(pathItem)
        .filter((method) => httpMethods.has(method))
        .map((method) => `${method.toUpperCase()} ${path}`),
    )
    .sort()
}

function matrixOperations(): string[] {
  return [
    ...matrix.token.map(({ method, path }) => `${method} ${path}`),
    ...matrix.tables.flatMap(({ resource, methods }) =>
      methods.map((method) => `${method} /api/db/${resource}`),
    ),
    ...matrix.rpcs.map(({ name }) => `POST /api/db/rpc/${name}`),
  ].sort()
}

function rpcPathsIn(files: string[]): string[] {
  const matches = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/\/api\/db\/rpc\/([a-z_]+)/g)].map(
      (match) => match[1],
    ),
  )

  return [...new Set(matches)].sort()
}

function rpcWrapperBlock(file: string, name: string): string {
  const source = readFileSync(file, 'utf8')
  const marker = `/api/db/rpc/${name}`
  const markerIndex = source.indexOf(marker)
  expect(markerIndex, `${marker} in ${file}`).toBeGreaterThanOrEqual(0)

  const methodStarts = [
    ...source.matchAll(/\n\s+(?:(?:async\s+)?def|async)\s+[a-zA-Z_]\w*\s*\(/g),
  ].map((match) => match.index)

  const start = methodStarts.filter((index) => index <= markerIndex).at(-1) ?? 0
  const end = methodStarts.find((index) => index > markerIndex)

  return source.slice(start, end)
}

/** The request body of one generated RPC operation. */
const jsonRequestBody = z.object({
  requestBody: z.object({
    content: z.record(
      z.string(),
      z.object({
        schema: z.object({ required: z.array(z.string()).optional() }),
      }),
    ),
  }),
})

function rpcRequiredParameters(name: string): string[] {
  const operation = jsonRequestBody.parse(
    spec.paths[`/api/db/rpc/${name}`].post,
  )

  return operation.requestBody.content['application/json'].schema.required ?? []
}

function declaredStrings(file: string, name: string): string[] {
  const source = readFileSync(file, 'utf8')

  const declaration = source.match(
    new RegExp(`${name}\\s*=\\s*[\\[(]([\\s\\S]*?)[\\])]`),
  )

  expect(declaration, `${name} in ${file}`).toBeTruthy()

  return [...(declaration?.[1] ?? '').matchAll(/['"]([^'"]+)['"]/g)].map(
    (match) => match[1],
  )
}

const pythonResources = [
  'agent_operations',
  'catalogues',
  'datasets',
  'people',
  'facility',
  'pipelines',
  'projects',
  'records',
  'search',
  'sheets',
  'webhooks',
  'workflows',
].map((name) => `sdks/python/src/sheetbase/resources/${name}.py`)

const typescriptResources = [
  'agent-operations',
  'catalogues',
  'datasets',
  'people',
  'facility',
  'pipelines',
  'projects',
  'records',
  'search',
  'sheets',
  'webhooks',
  'workflows',
].map((name) => `sdks/typescript/src/resources/${name}.ts`)

const resourceFiles = {
  agentOperations: {
    python: 'sdks/python/src/sheetbase/resources/agent_operations.py',
    typescript: 'sdks/typescript/src/resources/agent-operations.ts',
  },
  catalogues: {
    python: 'sdks/python/src/sheetbase/resources/catalogues.py',
    typescript: 'sdks/typescript/src/resources/catalogues.ts',
  },
  datasets: {
    python: 'sdks/python/src/sheetbase/resources/datasets.py',
    typescript: 'sdks/typescript/src/resources/datasets.ts',
  },
  people: {
    python: 'sdks/python/src/sheetbase/resources/people.py',
    typescript: 'sdks/typescript/src/resources/people.ts',
  },
  facility: {
    python: 'sdks/python/src/sheetbase/resources/facility.py',
    typescript: 'sdks/typescript/src/resources/facility.ts',
  },
  pipelines: {
    python: 'sdks/python/src/sheetbase/resources/pipelines.py',
    typescript: 'sdks/typescript/src/resources/pipelines.ts',
  },
  projects: {
    python: 'sdks/python/src/sheetbase/resources/projects.py',
    typescript: 'sdks/typescript/src/resources/projects.ts',
  },
  records: {
    python: 'sdks/python/src/sheetbase/resources/records.py',
    typescript: 'sdks/typescript/src/resources/records.ts',
  },
  search: {
    python: 'sdks/python/src/sheetbase/resources/search.py',
    typescript: 'sdks/typescript/src/resources/search.ts',
  },
  sheets: {
    python: 'sdks/python/src/sheetbase/resources/sheets.py',
    typescript: 'sdks/typescript/src/resources/sheets.ts',
  },
  webhooks: {
    python: 'sdks/python/src/sheetbase/resources/webhooks.py',
    typescript: 'sdks/typescript/src/resources/webhooks.ts',
  },
  workflows: {
    python: 'sdks/python/src/sheetbase/resources/workflows.py',
    typescript: 'sdks/typescript/src/resources/workflows.ts',
  },
} satisfies Partial<Record<string, { python: string; typescript: string }>>

/** The SDK files that wrap a matrix resource, when it has a hand-written one. */
function resourceFilesFor(resource: string) {
  for (const [name, files] of Object.entries(resourceFiles)) {
    if (name === resource) return files
  }

  return undefined
}

// The Python SDK's typed layer is generated from the contract
// (`pnpm sdk:generate`, checked in CI). Operations without a hand-written
// matrix decision are covered there and by both SDKs' generic table/RPC
// methods, so a new public endpoint never needs a matrix row to ship.
const generatedTables = readFileSync(
  'sdks/python/src/sheetbase/_generated/tables.py',
  'utf8',
)

const generatedRpc = readFileSync(
  'sdks/python/src/sheetbase/_generated/rpc.py',
  'utf8',
)

function inGeneratedLayer(operation: string): boolean {
  const [, path] = operation.split(' ')
  const rpc = path.match(/^\/api\/db\/rpc\/([a-z_0-9]+)$/)

  if (rpc) return generatedRpc.includes(`    def ${rpc[1]}(`)
  const table = path.match(/^\/api\/db\/([a-z_0-9]+)$/)

  if (table) return generatedTables.includes(`    name = "${table[1]}"`)

  return false
}

describe('SDK-01 public-contract support matrix', () => {
  it('only lists contract operations, each once', () => {
    const operations = matrixOperations()
    const contract = new Set(openApiOperations())

    for (const operation of operations) {
      expect(contract.has(operation), `${operation} is in the contract`).toBe(
        true,
      )
    }

    expect(new Set(operations).size).toBe(operations.length)
    expect(matrix.contract.apiVersion).toBe(spec.info.version)
    expect(matrix.contract.basePath).toBe('/api/db')
    expect(matrix.contract.source).toBe('docs/api/openapi/external-api-v0.json')
  })

  it('covers every other contract operation in the generated Python layer', () => {
    const listed = new Set(matrixOperations())

    const unlisted = openApiOperations().filter(
      (operation) => !listed.has(operation),
    )

    for (const operation of unlisted) {
      expect(
        inGeneratedLayer(operation),
        `${operation} is missing from the Python SDK: run pnpm sdk:generate`,
      ).toBe(true)
    }

    for (const operation of openApiOperations()) {
      if (operation.startsWith('POST /api/token')) continue
      expect(inGeneratedLayer(operation), operation).toBe(true)
    }
  })

  it('keeps version and error semantics aligned with the server contract', () => {
    expect(matrix.contract.tokenErrorCodes).toEqual(TOKEN_ERROR_CODES)
    expect(matrix.contract.errorCategories).toEqual(ERROR_CATEGORIES)

    for (const file of [
      'sdks/python/src/sheetbase/errors.py',
      'sdks/typescript/src/errors.ts',
    ]) {
      expect(declaredStrings(file, 'TOKEN_ERROR_CODES')).toEqual(
        matrix.contract.tokenErrorCodes,
      )
      expect(declaredStrings(file, 'ERROR_CATEGORIES')).toEqual(
        matrix.contract.errorCategories,
      )
    }

    expect(
      readFileSync('sdks/python/src/sheetbase/_version.py', 'utf8'),
    ).toContain(`API_VERSION = "${matrix.contract.apiVersion}"`)
    expect(readFileSync('sdks/typescript/src/version.ts', 'utf8')).toContain(
      `API_VERSION = "${matrix.contract.apiVersion}"`,
    )
  })

  it('keeps each published package version in step with its SDK source', () => {
    const npmPackage = z
      .object({ version: z.string() })
      .parse(JSON.parse(readFileSync('sdks/typescript/package.json', 'utf8')))

    const pyproject = readFileSync('sdks/python/pyproject.toml', 'utf8')
    const pythonVersion = pyproject.match(/^version\s*=\s*"([^"]+)"$/m)?.[1]

    expect(npmPackage.version).toBeTruthy()
    expect(readFileSync('sdks/typescript/src/version.ts', 'utf8')).toContain(
      `VERSION = "${npmPackage.version}"`,
    )
    expect(pythonVersion).toBeTruthy()
    expect(
      readFileSync('sdks/python/src/sheetbase/_version.py', 'utf8'),
    ).toContain(`__version__ = "${pythonVersion}"`)
  })

  it('makes deliberate and identical Python/TypeScript decisions', () => {
    const decisions = [...matrix.token, ...matrix.tables, ...matrix.rpcs]

    for (const decision of decisions) {
      expect(decision.python).toBe(decision.typescript)
    }

    expect(matrix.token.every((entry) => entry.python === 'automatic')).toBe(
      true,
    )
    expect(matrix.tables.every((entry) => entry.python === 'generic')).toBe(
      true,
    )
    expect(
      matrix.rpcs.every((entry) =>
        // The lab actions are reached through the SDKs' generic RPC helper.
        entry.resource === 'lab'
          ? entry.python === 'generic'
          : entry.python === 'resource',
      ),
    ).toBe(true)
  })

  it('has one dedicated wrapper in each SDK for every and only public RPC', () => {
    const wrapped = matrix.rpcs.filter(({ resource }) => resource !== 'lab')
    const names = wrapped.map(({ name }) => name).sort()
    expect(rpcPathsIn(pythonResources)).toEqual(names)
    expect(rpcPathsIn(typescriptResources)).toEqual(names)

    for (const { name, resource } of wrapped) {
      const files = resourceFilesFor(resource)
      expect(files, `${name} has a known resource`).toBeDefined()

      if (!files) throw new Error(`Unknown SDK resource: ${resource}`)
      expect(readFileSync(files.python, 'utf8')).toContain(
        `/api/db/rpc/${name}`,
      )
      expect(readFileSync(files.typescript, 'utf8')).toContain(
        `/api/db/rpc/${name}`,
      )

      for (const parameter of rpcRequiredParameters(name)) {
        expect(rpcWrapperBlock(files.python, name)).toContain(parameter)
        expect(rpcWrapperBlock(files.typescript, name)).toContain(parameter)
      }
    }
  })

  it('implements every generic table method in both clients', () => {
    const pythonClient = readFileSync(
      'sdks/python/src/sheetbase/client.py',
      'utf8',
    )

    const asyncPythonClient = readFileSync(
      'sdks/python/src/sheetbase/async_client.py',
      'utf8',
    )

    const typescriptClient = readFileSync(
      'sdks/typescript/src/client.ts',
      'utf8',
    )

    for (const method of ['get', 'head', 'post', 'patch']) {
      expect(pythonClient).toMatch(new RegExp(`def table_${method}\\(`))
      expect(asyncPythonClient).toMatch(
        new RegExp(`async def table_${method}\\(`),
      )
      expect(typescriptClient).toMatch(
        new RegExp(
          `async table${method[0].toUpperCase()}${method.slice(1)}\\(`,
        ),
      )
    }
  })

  it('keeps record_links reads in the frozen public contract', () => {
    // KNOW-03: relationship reads need no new endpoint — GET/HEAD
    // /api/db/record_links is the existing public domain contract and both
    // SDKs reach it through their generic table readers. Pin the frozen
    // surface so silently dropping link reads fails here.
    const pathItem = z
      .object({
        get: z.object({ operationId: z.string().optional() }).optional(),
        head: z.object({ operationId: z.string().optional() }).optional(),
      })
      .parse(spec.paths['/api/db/record_links'])

    expect(pathItem.get?.operationId).toBe('get_record_links')
    expect(pathItem.head?.operationId).toBe('head_record_links')

    const entry = matrix.tables.find(
      ({ resource }) => resource === 'record_links',
    )

    expect(entry?.methods).toContain('GET')
    expect(entry?.methods).toContain('HEAD')
  })
})
