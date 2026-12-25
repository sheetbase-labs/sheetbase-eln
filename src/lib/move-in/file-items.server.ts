import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { quantityForUnit } from '#/lib/dataset-column-unit'
import { ElnImportError, parseElnArchive } from '#/lib/eln/eln-import'
import { importElnPlan, realElnRoutesIo, storedArchive } from '#/lib/eln/routes'
import type { ElnRoutesIo } from '#/lib/eln/routes'
import type { ObjectStorage } from '#/lib/file-storage'
import { inferImportColumns } from '#/lib/import-infer'
import { ImportParseError } from '#/lib/import-parse'
import {
  commitFileImport,
  loadStoredFile,
  readAndParse,
} from '#/lib/import/server'
import type { SessionAuthContext } from '#/lib/request-auth'
import { postgrestInsert, postgrestRpc } from '#/lib/request-auth'

import { MOVE_DATA_FILE_ROWS } from './kinds'

/** A notebook or data file the runner brings in, as `lab_move_next_file` gives it. */
export const moveFileJob = z.object({
  id: z.string(),
  kind: z.enum(['notebooks', 'datafiles']),
  name: z.string(),
  fileRecordId: z.string().nullable().catch(null),
  importFileId: z.string().nullable().catch(null),
  sha256: z.string().nullable().catch(null),
  projectId: z.string().nullable().catch(null),
  source: z.string(),
})

export type MoveFileJob = z.infer<typeof moveFileJob>

/** What `finish_lab_move_file` records for the item. */
export type MoveFileResult =
  | { recordIds: string[]; oldIds: Array<string | null> }
  | { datasetId: string; revision: number | null }
  | { error: string }

export interface MoveFileDeps {
  context: SessionAuthContext
  request: Request
  storage: ObjectStorage
  /** `lab_move_old_ids`: each old ID one record still answers to, and its record ID. */
  oldIds: (ids: string[]) => Promise<Record<string, string>>
  io?: ElnRoutesIo
}

const MAX_OLD_ID_LOOKUPS = 20_000

/** Bring one notebook or data file of a move in, as the person who started it. */
export async function importMoveFile(
  job: MoveFileJob,
  deps: MoveFileDeps,
): Promise<MoveFileResult> {
  if (!job.projectId)
    return { error: 'Choose a project for this file to go in.' }

  return job.kind === 'notebooks'
    ? await importNotebook(job, job.projectId, deps)
    : await importDataFile(job, job.projectId, deps)
}

async function importNotebook(
  job: MoveFileJob,
  projectId: string,
  deps: MoveFileDeps,
): Promise<MoveFileResult> {
  const io = deps.io ?? realElnRoutesIo

  if (!job.fileRecordId) return { error: 'The notebook file is missing.' }

  const bytes = await storedArchive(
    job.fileRecordId,
    deps.context.token,
    deps.storage,
    io,
  )

  if (bytes === 'not_found') return { error: 'The notebook file is missing.' }

  if (bytes === 'too_large') return { error: 'The notebook file is too large.' }

  let plan

  try {
    plan = parseElnArchive(bytes)
  } catch (error) {
    if (error instanceof ElnImportError) return { error: error.message }
    throw error
  }

  const outcome = await importElnPlan(
    plan,
    projectId,
    deps.context,
    deps.request,
    io,
    deps.storage,
  )

  if (!outcome.ok) return { error: outcome.message }

  return {
    recordIds: outcome.created.map((c) => c.id),
    oldIds: outcome.created.map((c) => c.sourceIdentifier),
  }
}

async function importDataFile(
  job: MoveFileJob,
  projectId: string,
  deps: MoveFileDeps,
): Promise<MoveFileResult> {
  const { context } = deps

  if (!job.importFileId) return { error: 'The data file is missing.' }

  const file = await loadStoredFile(context.token, job.importFileId)

  if (!file || file.workspace_id !== context.workspaceId)
    return { error: 'The data file is missing.' }

  let sheet: Awaited<ReturnType<typeof readAndParse>>['sheet']

  try {
    ;({ sheet } = await readAndParse(deps.storage, file))
  } catch (failure) {
    // The reader refuses a file past the import row limit; say so, don't crash the move.
    if (failure instanceof ImportParseError) return { error: failure.message }

    throw failure
  }

  if (sheet.rows.length > MOVE_DATA_FILE_ROWS)
    return {
      error: `The file has ${sheet.rows.length.toLocaleString('en-GB')} rows; a data file brings in ${MOVE_DATA_FILE_ROWS.toLocaleString('en-GB')} at most. Split it, or keep it in the lakehouse.`,
    }

  const columns = inferImportColumns(sheet.headers, sheet.rows).filter(
    (c) => c.keep,
  )

  if (columns.length === 0 || sheet.rows.length === 0)
    return { error: 'The data file has no rows to bring in.' }

  // A cell that is an old system's ID becomes the ID of the record it moved
  // in as, so the data still points at the same sample.
  const textColumns = columns.filter((c) => c.type === 'text')

  const values = [
    ...new Set(
      sheet.rows.flatMap((row) =>
        textColumns.flatMap((c) => {
          const v = (row[c.source] ?? '').trim()

          return v ? [v] : []
        }),
      ),
    ),
  ].slice(0, MAX_OLD_ID_LOOKUPS)

  const found = values.length > 0 ? await deps.oldIds(values) : {}

  const now = new Map(
    Object.entries(found).map(([old, id]) => [old.trim().toLowerCase(), id]),
  )

  const rewrite = (value: string) =>
    now.get(value.trim().toLowerCase()) ?? value

  const fields = columns.map((c, index) => ({
    field_id: randomUUID(),
    key: c.key,
    label: c.name,
    logical_type: c.type,
    nullable: true,
    quantity: c.unit ? quantityForUnit(c.unit) : null,
    display_order: index + 1,
  }))

  const name = job.name.replace(/\.[a-z0-9]+$/i, '').trim() || job.name

  const structure = await postgrestRpc<{ schema_version_id: string }>(
    'create_dataset_structure_from_file',
    {
      p_workspace_id: context.workspaceId,
      p_name: name,
      p_fields: fields,
    },
    context.token,
  )

  const versionId = z
    .object({ schema_version_id: z.string() })
    .safeParse(structure.body).data?.schema_version_id

  if (structure.status >= 400 || !versionId)
    return { error: 'Could not make a dataset for this file.' }

  const created = await postgrestInsert<unknown>(
    'datasets',
    {
      workspace_id: context.workspaceId,
      schema_version_id: versionId,
      name,
      description: `Moved in from ${job.source} (${job.name}).`,
      primary_project_id: projectId,
      created_by_user_id: context.userId,
    },
    context.token,
  )

  const dataset = z
    .array(z.object({ id: z.string(), revision: z.coerce.number() }))
    .safeParse(created.body).data?.[0]

  if (created.status >= 400 || !dataset)
    return { error: 'Could not make a dataset for this file.' }

  const response = await commitFileImport(
    context,
    {
      fileId: file.id,
      datasetId: dataset.id,
      mapping: {
        sources: columns.map((c, index) => ({
          source: c.source,
          fieldId: fields[index].field_id,
          unit: c.unit,
          sourceUnit: c.unit,
        })),
      },
      idempotencyKey: `lab-move:${job.id}`,
    },
    {},
    deps.storage,
    rewrite,
  )

  const body = z
    .object({
      ok: z.boolean(),
      datasetRevision: z.number().nullish(),
      errors: z.array(z.object({ message: z.string().optional() })).catch([]),
    })
    .safeParse(await response.json())

  if (!body.success || !body.data.ok) {
    // The empty dataset is archived, so a retry starts clean.
    await postgrestRpc(
      'archive_dataset',
      { p_dataset_id: dataset.id, p_expected_revision: dataset.revision },
      context.token,
    ).catch(() => undefined)

    return {
      error:
        body.data?.errors.find((e) => e.message)?.message ??
        'The data file could not be brought in.',
    }
  }

  return { datasetId: dataset.id, revision: body.data.datasetRevision ?? null }
}
