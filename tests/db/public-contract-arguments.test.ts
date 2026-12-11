import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildExternalApiOpenApi } from '#/lib/public-api-openapi'

import { prepareTestDatabase } from './helpers'

// A public RPC is called by argument name: PostgREST finds the function whose
// argument names match the request body. A contract that names an argument the
// function does not have (or leaves out one it cannot do without) fails on
// every call, so every SDK method, MCP tool and assistant card built on it is
// dead. The Python SDK's live tests found three such mismatches; this keeps
// the rest honest.

interface FunctionRow {
  name: string
  argument_names: string[] | null
  inputs: number
  defaults: number
}

let migrator: Client
const functions = new Map<string, FunctionRow[]>()

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())

  const rows = await migrator.query<FunctionRow>(
    `select p.proname as name,
            p.proargnames as argument_names,
            p.pronargs::int as inputs,
            p.pronargdefaults::int as defaults
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'api' and p.prokind = 'f'`,
  )

  for (const row of rows.rows)
    functions.set(row.name, [...(functions.get(row.name) ?? []), row])
})

afterAll(async () => {
  await migrator.end()
})

interface Body {
  properties?: Record<string, unknown>
  required?: string[]
}

// Functions whose arguments have no default in the database although the
// contract marks them optional, so a call that leaves one out finds no
// function. Found by the Python SDK's live tests; each needs the contract to
// mark the argument required (and nullable), or the function to gain a default.
// Shrink this list, never grow it.
const REQUIRED_BUT_DOCUMENTED_OPTIONAL = new Set([
  'commit_dataset_import',
  'confirm_protocol_version_current',
  'create_webhook_subscription',
  'record_storage_readings',
  'report_project_status',
  'save_lineage_target',
  'save_publication_target',
  'save_scheduled_report',
  'set_field_plugin_type',
  'set_instrument_rate',
  'set_project_access_rule',
  'set_reagent_order_price',
  'set_sample_release_rules',
  'set_series_member_day',
])

function contractRpcs(): Array<{
  name: string
  arguments: string[]
  required: string[]
}> {
  const spec = buildExternalApiOpenApi()

  return Object.entries(spec.paths).flatMap(([path, item]) => {
    const name = path.match(/^\/api\/db\/rpc\/([a-z0-9_]+)$/)?.[1]
    const post = (item as { post?: { requestBody?: unknown } }).post
    if (!name || !post) return []

    const content = (
      post.requestBody as {
        content?: Record<string, { schema?: Body }>
      }
    )?.content
    const schema = content?.['application/json']?.schema

    return [
      {
        name,
        arguments: Object.keys(schema?.properties ?? {}),
        required: schema?.required ?? [],
      },
    ]
  })
}

describe('public RPC contract against the database functions', () => {
  it('names only arguments a function has, and gives every one it requires', () => {
    const wrong: string[] = []

    for (const rpc of contractRpcs()) {
      const candidates = functions.get(rpc.name) ?? []

      const matches = candidates.some((fn) => {
        const names = (fn.argument_names ?? []).slice(0, fn.inputs)
        const required = names.slice(0, fn.inputs - fn.defaults)

        return (
          rpc.arguments.every((argument) => names.includes(argument)) &&
          required.every((argument) => rpc.arguments.includes(argument))
        )
      })

      if (!matches)
        wrong.push(
          `${rpc.name}(${rpc.arguments.join(', ')}) vs ${
            candidates
              .map((fn) => `(${(fn.argument_names ?? []).join(', ')})`)
              .join(' or ') || 'no function'
          }`,
        )
    }

    expect(wrong).toEqual([])
  })

  it('marks as required every argument a function cannot be called without', () => {
    const wrong: string[] = []

    for (const rpc of contractRpcs()) {
      if (REQUIRED_BUT_DOCUMENTED_OPTIONAL.has(rpc.name)) continue

      const candidates = functions.get(rpc.name) ?? []

      const matches = candidates.some((fn) => {
        const names = (fn.argument_names ?? []).slice(0, fn.inputs)
        const required = names.slice(0, fn.inputs - fn.defaults)

        return required.every((argument) => rpc.required.includes(argument))
      })

      if (!matches)
        wrong.push(`${rpc.name}: required ${rpc.required.join(', ')}`)
    }

    expect(wrong).toEqual([])
  })
})
