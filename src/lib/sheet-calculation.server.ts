import { PooledClient } from '#/db/pool.server'
import { z } from 'zod'

import { env } from '#/env.server'
import { getAppSession } from '#/lib/auth'
import {
  buildFlagIndex,
  summariseExcludedValues,
  toDatasetValueFlag,
} from './dataset-flags'
import type {
  DatasetValueFlag,
  DatasetValueFlagWire,
  ExcludedValue,
  ExclusionSummary,
} from './dataset-flags'
import type { FieldDefinition } from './field-definition'
import {
  flaggedValueForProvenance,
  sheetInstanceCalculationSchema,
} from './sheet-calculation'
import type {
  SheetCalculationDependency,
  SheetCalculationInput,
  SheetCalculationValue,
} from './sheet-calculation'
import { evaluateSheetCalculation } from './sheet-calculation-evaluate'
import { fetchComposedSheetRows } from './sheet-composition-data'
import type { DataClient } from './data-client'
import { sheetInstanceStateSchema } from './sheet-instance'
import { parseSheetDefinitionConfiguration } from './sheet-definition'
import type { SheetDefinitionConfiguration } from './sheet-definition'

const requestSchema = z.strictObject({
  instanceId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  retryToken: z.string().uuid(),
  offset: z.number().int().min(0).max(10_000).default(0),
  limit: z.number().int().min(1).max(200).default(200),
})

type Snapshot = {
  instanceId: string
  workspaceId: string
  /** Null for a plain sheet made without a sheet layout. */
  definitionVersionId: string | null
  revision: number
  state: z.infer<typeof sheetInstanceStateSchema>
  composition: Awaited<ReturnType<typeof fetchComposedSheetRows>>

  flags?: DatasetValueFlag[]
}

type TrustedResult = {
  calculationId: string
  rowKey: string
  scope: 'definition' | 'instance'
  definitionVersionId: string | null
  expression: { language: 'sheetbase-formula-v1'; source: string }
  dependencies: SheetCalculationDependency[]
  outputField: FieldDefinition
  sourceRevisions: unknown[]
  dependencyProvenance: unknown[]
  resultKind: 'value' | 'error'
  value: SheetCalculationValue | null
  errorCode: string | null
  diagnostic: string | null
}

function sourceRevisions(row: Snapshot['composition']['rows'][number]) {
  return row.sources.map((source) =>
    source.sourceKind === 'dataset'
      ? {
          kind: 'dataset-row',
          bindingId: source.bindingId,
          datasetId: source.datasetId,
          rowId: source.rowId,
          revision: source.revision,
          matched: source.matched,
        }
      : {
          kind: 'record',
          bindingId: source.bindingId,
          recordId: source.recordId,
        },
  )
}

function snapshotFlagIndex(snapshot: Snapshot) {
  return buildFlagIndex(snapshot.flags ?? [])
}

interface SnapshotEvaluation {
  results: TrustedResult[]

  excluded: ExcludedValue[]
}

function parameterField(
  parameter: SheetDefinitionConfiguration['parameters'][number],
): FieldDefinition {
  return {
    fieldId: parameter.id,
    key: parameter.key,
    label: parameter.label,
    description: null,
    logicalType:
      parameter.type.kind === 'scalar' ? parameter.type.valueType : 'text',
    nullable: false,
    defaultValue: null,
    cardinality: 'one',
    quantity: null,
    validation: {},
    category: null,
    relationship: null,
    computation: { mode: 'stored' },
    lifecycle: 'active',
  }
}

function evaluateSheetSnapshot(snapshot: Snapshot): SnapshotEvaluation {
  const typedIn = snapshot.composition.identity.kind === 'local'
  const pinned = snapshot.composition.definitionConfiguration

  // A plain sheet has no layout to pin: its rows are the ones typed into it
  // and its calculations are its own.
  if (!typedIn && (!pinned || !snapshot.composition.boundProjection))
    throw new Error('Calculation requires a pinned composed Definition.')
  const flagIndex = snapshotFlagIndex(snapshot)

  const configuration: Pick<
    SheetDefinitionConfiguration,
    'columns' | 'calculations' | 'parameters'
  > = pinned
    ? parseSheetDefinitionConfiguration(pinned)
    : { columns: [], calculations: [], parameters: [] }

  const definitionColumns = new Map(
    configuration.columns.map((column) => [column.id, column]),
  )

  const localFields = new Map(
    snapshot.state.localFields.map((field) => [field.fieldId, field]),
  )

  const parameters = new Map(
    configuration.parameters.map((parameter) => [parameter.id, parameter]),
  )

  const definitionCalculations = configuration.calculations.flatMap(
    (calculation) => {
      const hasOverride = Object.hasOwn(
        snapshot.state.calculationOverrides,
        calculation.id,
      )

      const override = hasOverride
        ? snapshot.state.calculationOverrides[calculation.id]
        : undefined

      if (override && !override.enabled) return []
      const output = definitionColumns.get(calculation.outputColumnId)

      if (!output) throw new Error('Definition calculation output is missing.')

      return [
        {
          id: calculation.id,
          scope: 'definition' as const,
          expression: override ? override.expression : calculation.expression,
          outputField: output.field,
          dependencies: [
            ...calculation.inputColumnIds.map((id) => ({
              kind: 'column' as const,
              id,
            })),

            ...calculation.inputParameterIds.map((id) => ({
              kind: 'parameter' as const,
              id,
            })),
          ],
        },
      ]
    },
  )

  const instanceCalculations = (snapshot.state.instanceCalculations ?? [])
    .filter((calculation) => calculation.lifecycle === 'active')
    .map((calculation) => ({
      ...sheetInstanceCalculationSchema.parse(calculation),
      scope: 'instance' as const,
    }))

  const calculations = [...definitionCalculations, ...instanceCalculations]

  const calculationById = new Map(
    calculations.map((calculation) => [calculation.id, calculation]),
  )

  const projectionRows = new Map(
    (snapshot.composition.boundProjection?.rows ?? []).map((row) => [
      row.rowKey,
      row,
    ]),
  )

  const noBoundValues: NonNullable<ReturnType<typeof projectionRows.get>> = {
    rowKey: '',
    values: {},
  }

  const evaluatedRows: Snapshot['composition']['rows'] = typedIn
    ? Object.keys(snapshot.state.localValues)
        .filter((key) => !key.startsWith('sb-row-v1:'))
        .sort()
        .slice(
          snapshot.composition.offset,
          snapshot.composition.offset + snapshot.composition.limit,
        )
        .map((rowKey) => ({ rowKey, identityValues: [rowKey], sources: [] }))
    : snapshot.composition.rows

  const results: TrustedResult[] = []
  const excluded: ExcludedValue[] = []

  for (const row of evaluatedRows) {
    const projected = typedIn ? noBoundValues : projectionRows.get(row.rowKey)

    if (!projected) throw new Error('Bound projection row is missing.')
    const rowResults = new Map<string, TrustedResult>()
    const evaluating = new Set<string>()

    const evaluate = (calculationId: string): TrustedResult => {
      const cached = rowResults.get(calculationId)

      if (cached) return cached
      const calculation = calculationById.get(calculationId)

      if (!calculation) throw new Error('Unknown calculation dependency.')

      if (evaluating.has(calculationId)) {
        const cycle: TrustedResult = {
          calculationId,
          rowKey: row.rowKey,
          scope: calculation.scope,
          definitionVersionId:
            calculation.scope === 'definition'
              ? snapshot.definitionVersionId
              : null,
          expression: calculation.expression,
          dependencies: calculation.dependencies,
          outputField: calculation.outputField,
          sourceRevisions: sourceRevisions(row),
          dependencyProvenance: [],
          resultKind: 'error',
          value: null,
          errorCode: 'EVALUATION',
          diagnostic: 'Calculation dependency cycle.',
        }

        rowResults.set(calculationId, cycle)

        return cycle
      }

      evaluating.add(calculationId)

      const inputs: SheetCalculationInput[] = calculation.dependencies.map(
        (dependency) => {
          if (dependency.kind === 'local-field') {
            const field = localFields.get(dependency.id)

            if (!field) throw new Error('Unknown local calculation field.')

            const hasValues = Object.hasOwn(
              snapshot.state.localValues,
              row.rowKey,
            )

            const values = hasValues
              ? snapshot.state.localValues[row.rowKey]
              : undefined

            return {
              dependency,
              field,
              state:
                values !== undefined && Object.hasOwn(values, dependency.id)
                  ? 'present'
                  : 'missing',
              value: values?.[dependency.id],
              provenance: {
                kind: 'instance-local',
                instanceId: snapshot.instanceId,
                rowKey: row.rowKey,
                fieldId: dependency.id,
                instanceRevision: snapshot.revision,
              },
            }
          }

          if (dependency.kind === 'parameter') {
            const parameter = parameters.get(dependency.id)

            if (!parameter || parameter.type.kind !== 'scalar')
              throw new Error('Unknown Definition parameter dependency.')

            const resolved = snapshot.state.parameterValues?.find(
              (item) => item.parameterId === dependency.id,
            )

            const value = resolved ? resolved.value : parameter.defaultValue

            return {
              dependency,
              field: parameterField(parameter),
              state:
                value === undefined || value === null ? 'missing' : 'present',
              value,
              provenance: {
                kind: 'parameter',
                parameterId: dependency.id,
                instanceId: snapshot.instanceId,
                valueSource: resolved ? resolved.source : 'default',
                instanceRevision: snapshot.revision,
              },
            }
          }

          if (dependency.kind === 'calculation') {
            const dependencyResult = evaluate(dependency.id)
            const dependencyCalculation = calculationById.get(dependency.id)!

            return {
              dependency,
              field: dependencyCalculation.outputField,
              state:
                dependencyResult.resultKind === 'value'
                  ? 'present'
                  : dependencyResult.errorCode === 'EXCLUDED'
                    ? 'excluded'
                    : 'missing',
              value: dependencyResult.value,
              provenance: {
                kind: 'calculation',
                calculationId: dependency.id,
                rowKey: row.rowKey,
                resultKind: dependencyResult.resultKind,
              },
            }
          }

          const column = definitionColumns.get(dependency.id)

          if (!column) throw new Error('Unknown Definition column dependency.')

          if (column.source.kind === 'calculated') {
            const dependencyResult = evaluate(column.source.calculationId)

            return {
              dependency,
              field: column.field,
              state:
                dependencyResult.resultKind === 'value'
                  ? 'present'
                  : dependencyResult.errorCode === 'EXCLUDED'
                    ? 'excluded'
                    : 'missing',
              value: dependencyResult.value,
              provenance: {
                kind: 'calculation',
                calculationId: column.source.calculationId,
                rowKey: row.rowKey,
                resultKind: dependencyResult.resultKind,
              },
            }
          }

          if (column.source.kind === 'declared') {
            const typed = Object.hasOwn(snapshot.state.localValues, row.rowKey)
              ? snapshot.state.localValues[row.rowKey]
              : undefined

            const entered =
              typed !== undefined && Object.hasOwn(typed, dependency.id)
                ? typed[dependency.id]
                : undefined

            return {
              dependency,
              field: column.field,
              state:
                entered === undefined || entered === null
                  ? 'missing'
                  : 'present',
              value: entered ?? undefined,
              provenance: {
                kind: 'instance-local',
                instanceId: snapshot.instanceId,
                rowKey: row.rowKey,
                fieldId: dependency.id,
                instanceRevision: snapshot.revision,
              },
            }
          }

          if (!Object.hasOwn(projected.values, dependency.id))
            return {
              dependency,
              field: column.field,
              state: 'missing',
              provenance: {
                kind: 'definition-column',
                columnId: dependency.id,
              },
            }
          const bound = projected.values[dependency.id]

          const flag =
            bound.kind === 'present'
              ? flaggedValueForProvenance(bound.provenance, flagIndex)
              : undefined

          if (flag) {
            excluded.push({ rowId: flag.rowId, fieldId: flag.fieldId, flag })

            return {
              dependency,
              field: column.field,
              state: 'excluded',
              provenance: bound.provenance,
            }
          }

          return {
            dependency,
            field: column.field,
            state: bound.kind === 'unmatched' ? 'unmatched' : 'present',
            value: bound.kind === 'present' ? bound.value : undefined,
            provenance: bound.provenance,
          }
        },
      )

      const evaluated = evaluateSheetCalculation({
        calculationId,
        expression: calculation.expression.source,
        outputField: calculation.outputField,
        inputs,
      })

      const result: TrustedResult = {
        calculationId,
        rowKey: row.rowKey,
        scope: calculation.scope,
        definitionVersionId:
          calculation.scope === 'definition'
            ? snapshot.definitionVersionId
            : null,
        expression: calculation.expression,
        dependencies: calculation.dependencies,
        outputField: calculation.outputField,
        sourceRevisions: sourceRevisions(row),
        dependencyProvenance: evaluated.dependencyProvenance,
        resultKind: evaluated.status,
        value: evaluated.status === 'value' ? evaluated.value : null,
        errorCode: evaluated.status === 'error' ? evaluated.errorCode : null,
        diagnostic: evaluated.status === 'error' ? evaluated.diagnostic : null,
      }

      rowResults.set(calculationId, result)
      evaluating.delete(calculationId)

      return result
    }

    for (const calculation of calculations) evaluate(calculation.id)
    results.push(...rowResults.values())
  }

  return { results, excluded }
}

export function calculateSheetSnapshot(snapshot: Snapshot): TrustedResult[] {
  return evaluateSheetSnapshot(snapshot).results
}

export function calculateSheetSnapshotReport(
  snapshot: Snapshot,
): SheetSnapshotReport {
  const { results, excluded } = evaluateSheetSnapshot(snapshot)

  return { results, exclusions: summariseExcludedValues(excluded) }
}

export interface SheetSnapshotReport {
  results: TrustedResult[]
  exclusions: ExclusionSummary
}

export interface SheetCalculationBatch {
  instanceId: string
  revision: number
  rowCount: number
  calculationCount: number
  status: string
}

const sheetCalculationBatchSchema = z.object({
  instanceId: z.string(),
  revision: z.number(),
  rowCount: z.number(),
  calculationCount: z.number(),
  status: z.string(),
})

const thrownErrorSchema = z.looseObject({ code: z.string().optional() })

export interface SheetCalculationServerDeps {
  getSession: typeof getAppSession
  loadSnapshot: (
    actor: string,
    instanceId: string,
    offset: number,
    limit: number,
  ) => Promise<Snapshot>
  finalize: (
    actor: string,
    snapshot: Snapshot,
    retryToken: string,
    results: TrustedResult[],
  ) => Promise<SheetCalculationBatch>
}

export function plainSheetComposition(input: {
  instanceId: string
  revision: number
  offset: number
  limit: number
}): Snapshot['composition'] {
  return {
    instanceId: input.instanceId,
    revision: input.revision,
    offset: input.offset,
    limit: input.limit,
    hasMore: false,
    localFieldIds: [],
    identity: {
      kind: 'local',
      columnIds: [input.instanceId],
      logicalTypes: ['text'],
    },
    rows: [],
  }
}

async function loadSnapshot(
  actor: string,
  instanceId: string,
  offset: number,
  limit: number,
): Promise<Snapshot> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })
  await client.connect()

  try {
    await client.query(
      'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
    )

    const instance = (
      await client.query<{
        id: string
        workspace_id: string
        source_definition_version_id: string | null
        revision: string
        state: unknown
      }>(
        `SELECT i.id,i.workspace_id,i.source_definition_version_id,i.revision,i.state
           FROM api.sheet_instances i JOIN api.workspace_memberships m
             ON m.workspace_id=i.workspace_id AND m.user_id=$2
          WHERE i.id=$1 AND i.lifecycle='active'`,
        [instanceId, actor],
      )
    ).rows.at(0)

    if (!instance)
      throw Object.assign(
        new Error('Composed Sheet Instance is unavailable.'),
        {
          code: '42501',
        },
      )
    await client.query('SET LOCAL ROLE authenticated')
    await client.query(`SELECT set_config('request.jwt.claims',$1,true)`, [
      JSON.stringify({
        sub: actor,
        workspace_id: instance.workspace_id,
        role: 'authenticated',
      }),
    ])

    if (!instance.source_definition_version_id) {
      // A plain sheet is typed in: there are no source rows to compose, only
      // the rows in its own state. The read below applies the same object
      // access check the composed read does.
      await client.query(
        `SELECT api.read_sheet_instance_calculation_results($1,'[]'::jsonb)`,
        [instanceId],
      )
      await client.query('COMMIT')

      return {
        instanceId,
        workspaceId: instance.workspace_id,
        definitionVersionId: null,
        revision: Number(instance.revision),
        state: sheetInstanceStateSchema.parse(instance.state),
        composition: plainSheetComposition({
          instanceId,
          revision: Number(instance.revision),
          offset,
          limit,
        }),
        flags: [],
      }
    }

    const raw = (
      await client.query<{ result: unknown }>(
        `SELECT api.query_sheet_instance_rows($1,$2,$3) result`,
        [instanceId, limit, offset],
      )
    ).rows[0].result

    const dataClient: DataClient = {
      // SAFETY: the one call through this adapter is the composed-sheet read,

      rpc: async <T>() => raw as T,
      list: async () => [],
      count: async () => 0,
      insert: async () => {
        throw new Error('unsupported')
      },
      patch: async () => [],
      remove: async () => [],
    }

    const composition = await fetchComposedSheetRows(
      instanceId,
      { offset, limit },
      dataClient,
    )

    const datasetIds = Array.from(
      new Set(
        composition.rows.flatMap((row) =>
          row.sources
            .filter((source) => source.sourceKind === 'dataset')
            .map((source) => source.datasetId),
        ),
      ),
    )

    const flags: DatasetValueFlag[] =
      datasetIds.length > 0
        ? (
            await client.query<DatasetValueFlagWire>(
              `SELECT id,dataset_id,row_id,field_id,kind,source,reason,comment,set_at,cleared_at
                 FROM api.dataset_value_flags
                WHERE cleared_at IS NULL AND dataset_id = ANY($1::uuid[])`,
              [datasetIds],
            )
          ).rows.map(toDatasetValueFlag)
        : []

    await client.query('COMMIT')

    return {
      instanceId,
      workspaceId: instance.workspace_id,
      definitionVersionId: instance.source_definition_version_id,
      revision: Number(instance.revision),
      state: sheetInstanceStateSchema.parse(instance.state),
      composition,
      flags,
    }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    await client.end()
  }
}

async function finalize(
  actor: string,
  snapshot: Snapshot,
  retryToken: string,
  results: TrustedResult[],
): Promise<SheetCalculationBatch> {
  const client = new PooledClient({
    connectionString: env.FORMULA_DATABASE_URL,
  })

  await client.connect()

  try {
    await client.query('BEGIN')
    await client.query('SET LOCAL ROLE formula_writer')

    const response = await client.query<{ result: unknown }>(
      `SELECT internal.apply_trusted_sheet_calculation($1,$2,$3,$4,$5::jsonb) result`,
      [
        actor,
        snapshot.instanceId,
        snapshot.revision,
        retryToken,
        JSON.stringify(results),
      ],
    )

    await client.query('COMMIT')

    return sheetCalculationBatchSchema.parse(response.rows[0].result)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    await client.end()
  }
}

export async function handleSheetCalculation(
  request: Request,
  deps: SheetCalculationServerDeps = {
    getSession: getAppSession,
    loadSnapshot,
    finalize,
  },
) {
  const session = await deps.getSession(request.headers)

  if (!session)
    return Response.json(
      {
        error: {
          code: 'unauthenticated',
          message: 'Authentication is required.',
        },
      },
      { status: 401 },
    )
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))

  if (!parsed.success)
    return Response.json(
      {
        error: {
          code: 'invalid_request',
          message: 'Invalid calculation request.',
        },
      },
      { status: 400 },
    )

  try {
    const snapshot = await deps.loadSnapshot(
      session.user.id,
      parsed.data.instanceId,
      parsed.data.offset,
      parsed.data.limit,
    )

    if (snapshot.revision !== parsed.data.expectedRevision)
      return Response.json(
        {
          error: {
            code: 'stale_revision',
            message: 'Sheet Instance changed; retry.',
          },
        },
        { status: 409 },
      )
    const { results, exclusions } = calculateSheetSnapshotReport(snapshot)

    const finalized = await deps.finalize(
      session.user.id,
      snapshot,
      parsed.data.retryToken,
      results,
    )

    return Response.json({ ...finalized, exclusions })
  } catch (error) {
    const coded = thrownErrorSchema.safeParse(error)
    const code = coded.success ? coded.data.code : undefined

    const status = code === 'SB073' ? 409 : code === '42501' ? 403 : 500

    return Response.json(
      {
        error: {
          code:
            status === 409
              ? 'stale_revision'
              : status === 403
                ? 'forbidden'
                : 'calculation_failed',
          message:
            status === 409
              ? 'Sheet Instance changed; retry.'
              : status === 403
                ? 'Sheet Instance is unavailable.'
                : 'Sheet calculation failed.',
        },
      },
      { status },
    )
  }
}
