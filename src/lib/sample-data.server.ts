import { and, eq } from 'drizzle-orm'

import { db as appDb } from '#/db/client.server'
import {
  user,
  workspaceMemberships,
  workspaceSettings,
  workspaces,
} from '#/db/schema'
import { DESIGN_WORKSPACE_IDS, designSteps } from '#/db/seed/design'
import { joinDesignAsLead } from '#/db/seed/design-lead'
import { FIXTURE_USER_EMAIL, FIXTURE_USER_ID } from '#/db/seed/identities'
import { seedUrl } from '#/db/seed/url'
import { logger } from '#/lib/logger'

type Db = typeof appDb

export interface SampleDataStatus {
  loaded: boolean

  demoWorkspaceId: string | null
}

export type AddSampleDataResult =
  | { ok: true; workspaceId: string }
  | { ok: false; reason: 'loaded_elsewhere' }
  | { ok: false; reason: 'loading' }

export const DEMO_WORKSPACE_ID = DESIGN_WORKSPACE_IDS.processDevelopment

const JOIN_BEFORE_STEP = 'design demo file bytes'

async function isLoaded(db: Db): Promise<boolean> {
  const rows = await db
    .select({ at: workspaceSettings.setupCompletedAt })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.workspaceId, DEMO_WORKSPACE_ID))
    .limit(1)

  return rows.at(0)?.at != null
}

async function findDemoWorkspace(
  db: Db,
  userId: string,
): Promise<string | null> {
  if (!(await isLoaded(db))) return null

  const rows = await db
    .select({ id: workspaceMemberships.workspaceId })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, DEMO_WORKSPACE_ID),
        eq(workspaceMemberships.userId, userId),
      ),
    )
    .limit(1)

  return rows.at(0)?.id ?? null
}

export async function sampleDataStatus(
  userId: string,
  db: Db = appDb,
): Promise<SampleDataStatus> {
  const demoWorkspaceId = await findDemoWorkspace(db, userId)

  return { loaded: demoWorkspaceId !== null, demoWorkspaceId }
}

let inflight: Promise<void> | undefined
let inflightFor: string | undefined

export function resetSampleDataLoad(): void {
  inflight = undefined
  inflightFor = undefined
}

export async function sampleDataIsTheirs(
  userId: string,
  db: Db = appDb,
): Promise<boolean> {
  if (inflight && inflightFor === userId) return true

  return (await findDemoWorkspace(db, userId)) !== null
}

const WAIT_MS = 20_000

export async function addSampleData(
  input: { userId: string },
  db: Db = appDb,
  waitMs: number = WAIT_MS,
): Promise<AddSampleDataResult> {
  const { userId } = input

  if (!inflight) {
    const existing = await findDemoWorkspace(db, userId)

    if (existing) return { ok: true, workspaceId: existing }

    if (await isLoaded(db)) return { ok: false, reason: 'loaded_elsewhere' }

    seedUrl(process.env.PGRST_DB_URI ?? '', 'PGRST_DB_URI')

    inflightFor = userId
    inflight = loadSample(db, userId).finally(() => {
      inflight = undefined
      inflightFor = undefined
    })

    inflight.catch((error) => {
      logger.error('demo load failed', {
        error: error instanceof Error ? error.message : String(error),

        cause:
          error instanceof Error && error.cause instanceof Error
            ? error.cause.message
            : undefined,
      })
    })
  }

  const running = inflight

  const outcome = await Promise.race([
    running.then(() => 'done' as const),
    new Promise<'wait'>((resolve) => setTimeout(() => resolve('wait'), waitMs)),
  ])

  if (outcome === 'wait') return { ok: false, reason: 'loading' }

  return { ok: true, workspaceId: DEMO_WORKSPACE_ID }
}

async function loadSample(db: Db, userId: string): Promise<void> {
  await db
    .insert(user)
    .values({
      id: FIXTURE_USER_ID,
      name: 'Fixture Owner',
      email: FIXTURE_USER_EMAIL,
      emailVerified: true,
    })
    .onConflictDoNothing()

  for (const step of designSteps) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The person joins once, at a fixed point in the ordered steps.
    if (step.name === JOIN_BEFORE_STEP) await joinDesignAsLead(db, userId)

    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The steps build on each other (workspaces, then projects, then their records and data), so each one is written before the next reads it.
    await step.run(db)
    logger.info('demo load step done', { step: step.name })
  }

  await db
    .update(workspaces)
    .set({ name: 'Demo' })
    .where(eq(workspaces.id, DEMO_WORKSPACE_ID))

  if (userId !== FIXTURE_USER_ID) {
    await db
      .delete(workspaceMemberships)
      .where(
        and(
          eq(workspaceMemberships.workspaceId, DEMO_WORKSPACE_ID),
          eq(workspaceMemberships.userId, FIXTURE_USER_ID),
        ),
      )
  }

  await db
    .insert(workspaceSettings)
    .values({
      workspaceId: DEMO_WORKSPACE_ID,
      createdByUserId: userId,
      setupCompletedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: workspaceSettings.workspaceId,
      set: { setupCompletedAt: new Date() },
    })
}
