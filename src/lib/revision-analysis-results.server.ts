import { z } from 'zod'

import { PooledClient } from '#/db/pool.server'
import { env } from '#/env.server'
import { getAppSession } from '#/lib/auth'
import { analysisResultsToRecord } from './frozen-sheet-analysis'
import type { AnalysisResultToRecord } from './frozen-sheet-analysis'
import { pinnedTargets } from './pinned-dataset-analysis'
import type { PinnedRead, PinnedTarget } from './pinned-dataset-analysis'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'
import type { DatasetValueFlag } from './dataset-flags'
import type { DatasetRowInput } from './dataset-product'
import { sheetEvidenceFromRevisionRows } from './sheet-evidence'
import type {
  FrozenSheetEvidence,
  RevisionSheetEvidenceRow,
} from './sheet-evidence'

const requestSchema = z.strictObject({ revisionId: z.string().uuid() })

/** What the server reads of a frozen revision to work its analyses out. */
export interface FrozenRevisionForAnalysis {
  blocks: unknown[]
  evidence: FrozenSheetEvidence[]
  recordedBlockIds: string[]
  /** Rows read for analyses pinned to a dataset version, by block id. */
  pinned?: Map<string, PinnedRead>
}

export interface RevisionAnalysisResultsDeps {
  getSession: (headers: Headers) => Promise<{ user: { id: string } } | null>
  load: (
    actor: string,
    revisionId: string,
  ) => Promise<FrozenRevisionForAnalysis | null>
  record: (
    actor: string,
    revisionId: string,
    results: AnalysisResultToRecord[],
  ) => Promise<number>
}

const blocksSchema = z.array(z.unknown()).catch([])

const PAGE = 1000
const ROW_CEILING = 100_000

const rowPage = z.object({
  totalCount: z.number(),
  rows: z.array(
    z.object({
      rowId: z.string(),
      values: z.record(z.string(), z.json()),
    }),
  ),
})

interface Reader {
  query: (text: string, values: unknown[]) => Promise<{ rows: unknown[] }>
}

/** Reads the rows a dataset version pinned, as the person asking may see them. */
async function readPinned(
  client: Reader,
  target: PinnedTarget,
): Promise<PinnedRead> {
  if (target.rowCount > ROW_CEILING)
    return {
      ok: false,
      error: `The pinned dataset version holds more than ${ROW_CEILING} rows.`,
    }

  const rows: DatasetRowInput[] = []
  let totalCount = 0

  try {
    do {
      const page = rowPage.parse(
        (
          await client.query(
            `SELECT api.query_dataset_version_rows($1,$2,$3) AS page`,
            [target.datasetVersionId, PAGE, rows.length],
          )
        ).rows.map((row) => z.object({ page: z.unknown() }).parse(row).page)[0],
      )

      totalCount = page.totalCount

      for (const row of page.rows)
        rows.push({ ...row.values, [CHART_ROW_ID_KEY]: row.rowId })

      if (page.rows.length === 0) break
    } while (rows.length < totalCount)

    const flags =
      target.exclusionPolicy === 'exclude_bound_fields'
        ? z
            .array(z.custom<DatasetValueFlag>())
            .parse(
              (
                await client.query(
                  `SELECT api.analysis_dataset_version_flags($1) AS flags`,
                  [target.datasetVersionId],
                )
              ).rows
                .map((row) => z.object({ flags: z.unknown() }).parse(row).flags)
                .at(0),
            )
        : []

    return {
      ok: true,
      rows,
      flags,
      totalCount: rows.length === totalCount ? totalCount : -1,
    }
  } catch {
    return {
      ok: false,
      error: 'The pinned dataset version could not be read.',
    }
  }
}

export async function loadFrozenRevision(
  connectionString: string,
  actor: string,
  revisionId: string,
): Promise<FrozenRevisionForAnalysis | null> {
  const client = new PooledClient({ connectionString })
  await client.connect()

  try {
    await client.query('BEGIN READ ONLY')

    const revision = (
      await client.query<{ workspace_id: string }>(
        `SELECT r.workspace_id FROM api.revisions r
           JOIN api.workspace_memberships m
             ON m.workspace_id = r.workspace_id AND m.user_id = $2
          WHERE r.id = $1`,
        [revisionId, actor],
      )
    ).rows.at(0)

    if (!revision) {
      await client.query('ROLLBACK')

      return null
    }

    // Read as the person asking, so what they may not see is not worked out.
    await client.query('SET LOCAL ROLE authenticated')
    await client.query(`SELECT set_config('request.jwt.claims',$1,true)`, [
      JSON.stringify({
        sub: actor,
        workspace_id: revision.workspace_id,
        role: 'authenticated',
      }),
    ])

    const snapshot = (
      await client.query<{ canonical_snapshot: { blocks?: unknown } }>(
        `SELECT canonical_snapshot FROM api.revisions WHERE id = $1`,
        [revisionId],
      )
    ).rows.at(0)

    if (!snapshot) {
      await client.query('ROLLBACK')

      return null
    }

    const evidence = await client.query<RevisionSheetEvidenceRow>(
      `SELECT block_id, instance_id, instance_revision, source_definition_version_id,
              instance_state, dataset_versions, composed_grid
         FROM api.revision_sheet_evidence WHERE revision_id = $1`,
      [revisionId],
    )

    const recorded = await client.query<{ block_id: string }>(
      `SELECT block_id FROM api.revision_analysis_results WHERE revision_id = $1`,
      [revisionId],
    )

    const blocks = blocksSchema.parse(snapshot.canonical_snapshot.blocks)
    const recordedBlockIds = recorded.rows.map((row) => row.block_id)
    const pinned = new Map<string, PinnedRead>()

    for (const target of pinnedTargets(blocks, new Set(recordedBlockIds))) {
      await client.query('SAVEPOINT pinned_read')
      const read = await readPinned(client, target)

      await client.query(
        read.ok
          ? 'RELEASE SAVEPOINT pinned_read'
          : 'ROLLBACK TO SAVEPOINT pinned_read',
      )
      pinned.set(target.blockId, read)
    }

    await client.query('COMMIT')

    return {
      blocks,
      evidence: [...sheetEvidenceFromRevisionRows(evidence.rows).values()],
      recordedBlockIds,
      pinned,
    }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    await client.end()
  }
}

export async function recordAnalysisResults(
  connectionString: string,
  actor: string,
  revisionId: string,
  results: AnalysisResultToRecord[],
): Promise<number> {
  const client = new PooledClient({ connectionString })

  await client.connect()

  try {
    await client.query('BEGIN')
    await client.query('SET LOCAL ROLE formula_writer')

    const response = await client.query<{ inserted: number }>(
      `SELECT internal.record_revision_analysis_results($1,$2,$3::jsonb) AS inserted`,
      [actor, revisionId, JSON.stringify(results)],
    )

    await client.query('COMMIT')

    return response.rows[0].inserted
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    await client.end()
  }
}

/**
 * Works out, from the sheet frozen with a revision, the numbers of its sheet
 * analyses and records them once. The server does the arithmetic, so the
 * recorded values can be trusted; they stay as recorded if the code changes.
 */
export async function handleRevisionAnalysisResults(
  request: Request,
  deps: RevisionAnalysisResultsDeps = {
    getSession: getAppSession,
    load: (actor, revisionId) =>
      loadFrozenRevision(env.DATABASE_URL, actor, revisionId),
    record: (actor, revisionId, results) =>
      recordAnalysisResults(
        env.FORMULA_DATABASE_URL,
        actor,
        revisionId,
        results,
      ),
  },
) {
  const session = await deps.getSession(request.headers)

  if (!session)
    return Response.json(
      { error: { code: 'unauthenticated', message: 'Sign in first.' } },
      { status: 401 },
    )
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))

  if (!parsed.success)
    return Response.json(
      { error: { code: 'invalid_request', message: 'Name a revision.' } },
      { status: 400 },
    )

  try {
    const frozen = await deps.load(session.user.id, parsed.data.revisionId)

    if (!frozen)
      return Response.json(
        { error: { code: 'not_found', message: 'Revision not found.' } },
        { status: 404 },
      )

    const results = analysisResultsToRecord(
      frozen.blocks,
      frozen.evidence,
      new Set(frozen.recordedBlockIds),
      frozen.pinned,
    )

    const recorded =
      results.length > 0
        ? await deps.record(session.user.id, parsed.data.revisionId, results)
        : 0

    return Response.json({ recorded })
  } catch {
    return Response.json(
      {
        error: {
          code: 'analysis_record_failed',
          message: 'The analysis numbers could not be recorded.',
        },
      },
      { status: 500 },
    )
  }
}
