import type { DataClient } from './data-client'
import { z } from 'zod'
import {
  applyScientificRowChanges,
  decodeScientificValue,
  mutateScientificFormula,
} from './scientific-sheet-data'
import type {
  FormulaDefinitionWire,
  ScientificRowWire,
  ScientificTableWire,
  ScientificEdit,
  ScientificValues,
  FormulaMutationInput,
} from './scientific-sheet-data'
import type { ScientificScalar } from './scientific-literals'
import { normalizeExponentiation } from './formula-ir'
import { DataClientError } from './data-client'

export type SaveStatus = 'idle' | 'saving' | 'retrying' | 'error' | 'saved'

export interface PendingCell {
  rowIndex: number
  rowId: string | null
  columnId: string
  fieldName: string
  raw: unknown
  generation: number
}

type PendingFormulaWrite = {
  rowId: string
  columnId: string
} & (
  | { source: string; existing?: FormulaDefinitionWire }
  | { replacement: ScientificScalar; existing: FormulaDefinitionWire }
)

class LocalValidationError extends Error {}

async function inOrder<T>(
  items: readonly T[],
  run: (item: T) => Promise<void>,
  index = 0,
): Promise<void> {
  if (index >= items.length) return

  await run(items[index])
  await inOrder(items, run, index + 1)
}

const formulaSourceSchema = z.string().startsWith('=')

const rawScalarSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.undefined(),
])

export interface CoordinatorConfig {
  client: DataClient

  coalesceMs?: number

  maxRetries?: number

  getCanonicalRows: () => ScientificRowWire[]

  getFormulaByCell: () => Map<string, FormulaDefinitionWire>

  getTable: () => ScientificTableWire | null

  isReadOnly: () => boolean

  onRowsUpdated: (rows: ScientificRowWire[]) => void

  onProvisionalRowReplaced: (provisionalId: string, realId: string) => void

  onDraftsCleared: (cells: PendingCell[]) => void

  onIssues: (issues: Array<{ key: string; message: string }>) => void

  onStatusChange: (status: SaveStatus) => void

  onCalculationNeeded: (reconcileRows: boolean) => void

  onRefetchRows: () => void

  onFormulaPersisted?: (
    target: { tableId: string; rowId: string; columnId: string },
    source: string | null,
  ) => void
}

export class GridOperationCoordinator {
  private readonly config: CoordinatorConfig
  private readonly coalesceMs: number
  private readonly maxRetries: number
  private pendingCells = new Map<string, PendingCell>()

  private provisionalInserts = new Set<string>()
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private isFlushing = false
  private status: SaveStatus = 'idle'
  private generation = 0
  private destroyed = false

  private formulaRowVersions = new Map<string, number>()

  constructor(config: CoordinatorConfig) {
    this.config = config
    this.coalesceMs = config.coalesceMs ?? 300
    this.maxRetries = config.maxRetries ?? 3
  }

  getStatus(): SaveStatus {
    return this.status
  }

  hasPendingEdits(): boolean {
    return (
      this.pendingCells.size > 0 ||
      this.isFlushing ||
      this.provisionalInserts.size > 0
    )
  }

  registerProvisionalRow(rowId: string): void {
    if (this.config.isReadOnly()) return
    this.provisionalInserts.add(rowId)
    this.scheduleFlush()
  }

  enqueue(cells: PendingCell[]): void {
    if (this.destroyed || this.config.isReadOnly() || cells.length === 0) return

    for (const cell of cells) {
      const key = `${cell.rowId ?? `new:${cell.rowIndex}`}:${cell.columnId}`
      this.pendingCells.set(key, cell)
    }

    this.scheduleFlush()
  }

  async flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }

    await this.doFlush(0)
  }

  async retry(): Promise<void> {
    if (this.status !== 'error') return

    await this.doFlush(0)
  }

  destroy(): void {
    this.destroyed = true

    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
  }

  private scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      void this.doFlush(0)
    }, this.coalesceMs)
  }

  private setStatus(status: SaveStatus): void {
    if (this.status === status) return
    this.status = status
    this.config.onStatusChange(status)
  }

  private isDestroyed(): boolean {
    return this.destroyed
  }

  private async doFlush(attempt: number): Promise<void> {
    if (this.isDestroyed() || this.config.isReadOnly()) return

    if (this.isFlushing) return

    if (
      this.pendingCells.size === 0 &&
      this.provisionalInserts.size === 0 &&
      attempt === 0
    )
      return

    const table = this.config.getTable()

    if (!table) return

    this.isFlushing = true
    const cells = [...this.pendingCells.values()]

    if (attempt === 0) this.pendingCells.clear()

    const batchGeneration = ++this.generation
    this.setStatus('saving')

    try {
      const changedRows = await this.processBatch(table, cells, batchGeneration)

      if (this.isDestroyed()) return
      this.config.onRowsUpdated(changedRows)
      this.config.onDraftsCleared(cells)
      this.config.onIssues([])

      const formulaChanged = cells.some(
        (cell) =>
          formulaSourceSchema.safeParse(cell.raw).success ||
          (!!cell.rowId &&
            this.config
              .getFormulaByCell()
              .has(`${cell.rowId}/${cell.columnId}`)),
      )

      this.config.onCalculationNeeded(formulaChanged && changedRows.length > 0)
      this.setStatus('saved')
    } catch (error) {
      const isLocalValidation = error instanceof LocalValidationError

      const isStaleVersion =
        error instanceof DataClientError && error.code === 'stale_version'

      if (isStaleVersion) {
        this.config.onRefetchRows()
        const affected = new Map<string, { key: string; message: string }>()

        for (const cell of cells) {
          const rowKey = cell.rowId ?? `new:${cell.rowIndex}`
          affected.set(rowKey, {
            key: `${rowKey}:conflict`,
            message: `Row ${cell.rowIndex + 1} changed elsewhere. Your entered values remain in the grid.`,
          })
        }

        this.config.onIssues([...affected.values()])
        this.setStatus('error')

        return
      }

      const isNonRetryableError =
        error instanceof DataClientError &&
        (error.status === 400 || error.status === 401 || error.status === 403)

      if (isNonRetryableError) {
        this.config.onIssues(
          cells.map((cell) => ({
            key: `${cell.rowId ?? `new:${cell.rowIndex}`}:${cell.columnId}`,
            message: error.message,
          })),
        )
        this.setStatus('error')

        return
      }

      if (!isLocalValidation) {
        if (attempt < this.maxRetries) {
          this.setStatus('retrying')
          this.isFlushing = false

          for (const cell of cells) {
            const key = `${cell.rowId ?? `new:${cell.rowIndex}`}:${cell.columnId}`

            if (!this.pendingCells.has(key)) this.pendingCells.set(key, cell)
          }

          await new Promise((resolve) =>
            setTimeout(resolve, 500 * (attempt + 1)),
          )
          await this.doFlush(attempt + 1)

          return
        }

        this.config.onRefetchRows()
      }

      this.setStatus('error')
    } finally {
      this.isFlushing = false

      if (this.pendingCells.size > 0) this.scheduleFlush()
    }
  }

  private async processBatch(
    table: ScientificTableWire,
    cells: PendingCell[],
    _batchGeneration: number,
  ): Promise<ScientificRowWire[]> {
    const canonical = this.config.getCanonicalRows()
    const canonicalById = new Map(canonical.map((row) => [row.id, row]))

    const columnsById = new Map(
      table.columns.map((column) => [column.id, column]),
    )

    const formulaByCell = this.config.getFormulaByCell()

    const edits = new Map<string, ScientificEdit>()

    const insertEntries: Array<{
      key: string
      values: ScientificValues
    }> = []

    const insertByKey = new Map<string, number>()
    const formulaWrites: PendingFormulaWrite[] = []

    const insertFormulas = new Map<
      string,
      { columnId: string; source: string }
    >()

    const errors: Array<{ key: string; message: string }> = []

    const isProvisional = (id: string | null): boolean =>
      !!id && id.startsWith('prov:')

    const ensureInsert = (key: string): ScientificValues => {
      let idx = insertByKey.get(key)

      if (idx === undefined) {
        idx = insertEntries.length
        insertEntries.push({ key, values: {} })
        insertByKey.set(key, idx)
      }

      return insertEntries[idx].values
    }

    for (const cell of cells) {
      const { rowIndex, rowId, columnId, raw } = cell
      const column = columnsById.get(columnId)

      if (!column) continue

      const row =
        rowId && !isProvisional(rowId) ? canonicalById.get(rowId) : undefined

      const existingFormula = row
        ? formulaByCell.get(`${row.id}/${column.id}`)
        : undefined

      const insertKey =
        rowId && isProvisional(rowId) ? rowId : `rowIndex:${rowIndex}`

      const source = formulaSourceSchema.safeParse(raw)

      if (source.success) {
        if (!row) {
          ensureInsert(insertKey)
          insertFormulas.set(insertKey, {
            columnId,
            source: normalizeExponentiation(source.data),
          })
        } else {
          formulaWrites.push({
            rowId: row.id,
            columnId,
            source: normalizeExponentiation(source.data),
            existing: existingFormula,
          })
        }

        continue
      }

      let value: ScientificScalar

      try {
        const decoded = rawScalarSchema.safeParse(raw)

        if (!decoded.success)
          throw new Error(`${column.label} must be a scalar value.`)

        value = decodeScientificValue(column, decoded.data)
      } catch (error) {
        errors.push({
          key: `${rowIndex}:${columnId}`,
          message: error instanceof Error ? error.message : 'Invalid value.',
        })
        continue
      }

      if (row) {
        if (existingFormula) {
          formulaWrites.push({
            rowId: row.id,
            columnId,
            replacement: value,
            existing: existingFormula,
          })
          continue
        }

        const edit: ScientificEdit = edits.get(row.id) ?? {
          rowId: row.id,
          expectedVersion: Math.max(
            Number(row.version),
            this.formulaRowVersions.get(row.id) ?? Number(row.version),
          ),
          values: {},
        }

        edit.values[columnId] = value
        edits.set(row.id, edit)
      } else {
        const values = ensureInsert(insertKey)
        values[columnId] = value
      }
    }

    for (const provId of this.provisionalInserts) {
      ensureInsert(provId)
    }

    if (errors.length) {
      this.config.onIssues(errors)
      throw new LocalValidationError('Some cells are invalid.')
    }

    let changedRows: ScientificRowWire[] = []

    if (edits.size || insertEntries.length) {
      const result = await applyScientificRowChanges(
        this.config.client,
        table.id,
        table.schema_version,
        [...edits.values()],
        insertEntries.map((e) => e.values),
      )

      if (!result.ok) {
        this.config.onIssues(
          result.errors.map((e) => ({
            key: `${e.rowId}:${e.columnId}`,
            message: e.message,
          })),
        )
        throw Object.assign(new Error('Some cells were rejected.'), {
          validation: true,
        })
      }

      changedRows = result.rows
    }

    const rowVersions = new Map(
      canonical.map((row) => [
        row.id,
        Math.max(
          Number(row.version),
          this.formulaRowVersions.get(row.id) ?? Number(row.version),
        ),
      ]),
    )

    for (const row of changedRows) rowVersions.set(row.id, Number(row.version))

    const canonicalIds = new Set(canonical.map((r) => r.id))
    const newRows = changedRows.filter((r) => !canonicalIds.has(r.id))

    for (let i = 0; i < insertEntries.length && i < newRows.length; i++) {
      const entry = insertEntries[i]
      const createdRow = newRows[i]

      if (entry.key.startsWith('prov:')) {
        this.provisionalInserts.delete(entry.key)
        this.config.onProvisionalRowReplaced(entry.key, createdRow.id)
      }

      const pendingFormula = insertFormulas.get(entry.key)

      if (pendingFormula) {
        formulaWrites.push({
          rowId: createdRow.id,
          columnId: pendingFormula.columnId,
          source: pendingFormula.source,
        })
      }
    }

    await inOrder(formulaWrites, async (formula) => {
      const expectedRowVersion = rowVersions.get(formula.rowId)

      if (expectedRowVersion === undefined) return

      const common = {
        target: {
          tableId: table.id,
          rowId: formula.rowId,
          columnId: formula.columnId,
        },
        expectedSchemaVersion: table.schema_version,
        expectedRowVersion,
      }

      const mutation: FormulaMutationInput =
        'source' in formula
          ? formula.existing
            ? {
                ...common,
                operation: 'update',
                expectedFormulaVersion: Number(formula.existing.version),
                source: formula.source,
              }
            : { ...common, operation: 'create', source: formula.source }
          : {
              ...common,
              operation: 'remove',
              expectedFormulaVersion: Number(formula.existing.version),
              replacement: formula.replacement,
            }

      await mutateScientificFormula(mutation)
      rowVersions.set(formula.rowId, expectedRowVersion + 1)
      this.formulaRowVersions.set(formula.rowId, expectedRowVersion + 1)

      this.config.onFormulaPersisted?.(
        {
          tableId: table.id,
          rowId: formula.rowId,
          columnId: formula.columnId,
        },
        'source' in formula ? formula.source : null,
      )
    })

    return changedRows
  }
}
