import { config } from 'dotenv'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '../schema'
import { DEV_SESSION_ID, resolveDevUserIdentity } from '#/lib/dev-identity'
import { monthSteps } from './month'
import { seedScale } from './scale'
import { DESIGN_WORKSPACE_IDS, designSteps } from './design'
import { buildDemoSteps } from './demo-steps'
import { joinDesignAsLead } from './design-lead'
import { bootstrapWorkspaceForUser } from '#/lib/bootstrap'
import {
  FIXTURE_PROJECT_ID,
  FIXTURE_PROJECT_KEY,
  FIXTURE_USER_EMAIL,
  FIXTURE_USER_ID,
  FIXTURE_WORKSPACE_ID,
  FIXTURE_WORKSPACE_SLUG,
} from './identities'

config({ path: ['.env.local', '.env'] })

export const DEV_USER = resolveDevUserIdentity(
  process.env.SHEETBASE_DEV_USER_ID,
  {
    name: process.env.SHEETBASE_DEV_USER_NAME,
    email: process.env.SHEETBASE_DEV_USER_EMAIL,
  },
)

export interface SeedStep {
  name: string
  run: (db: ReturnType<typeof createDb>) => Promise<void>
}

function createDb(databaseUrl: string) {
  return drizzle(databaseUrl, { schema })
}

export const fixtureSteps: Array<SeedStep> = [
  {
    name: 'fixture user',
    run: async (db) => {
      await db
        .insert(schema.user)
        .values({
          id: FIXTURE_USER_ID,
          name: 'Fixture Owner',
          email: FIXTURE_USER_EMAIL,
          emailVerified: true,
        })
        .onConflictDoUpdate({
          target: schema.user.id,
          set: { name: 'Fixture Owner', email: FIXTURE_USER_EMAIL },
        })
    },
  },
  {
    name: 'fixture workspace',
    run: async (db) => {
      await db
        .insert(schema.workspaces)
        .values({
          id: FIXTURE_WORKSPACE_ID,
          slug: FIXTURE_WORKSPACE_SLUG,
          name: 'Fixture Workspace',
        })
        .onConflictDoUpdate({
          target: schema.workspaces.id,
          set: { slug: FIXTURE_WORKSPACE_SLUG, name: 'Fixture Workspace' },
        })
    },
  },
  {
    name: 'fixture owner membership',
    run: async (db) => {
      await db
        .insert(schema.workspaceMemberships)
        .values({
          workspaceId: FIXTURE_WORKSPACE_ID,
          userId: FIXTURE_USER_ID,
          role: 'owner',
        })
        .onConflictDoUpdate({
          target: [
            schema.workspaceMemberships.workspaceId,
            schema.workspaceMemberships.userId,
          ],
          set: { role: 'owner' },
        })
    },
  },
  {
    name: 'fixture project',
    run: async (db) => {
      await db
        .insert(schema.projects)
        .values({
          id: FIXTURE_PROJECT_ID,
          workspaceId: FIXTURE_WORKSPACE_ID,
          key: FIXTURE_PROJECT_KEY,
          title: 'Fixture Project',

          leadUserId: FIXTURE_USER_ID,
        })

        .onConflictDoNothing()
    },
  },
  {
    name: 'auth-free development user',
    run: async (db) => {
      await db
        .insert(schema.user)
        .values({
          id: DEV_USER.id,
          name: DEV_USER.name,
          email: DEV_USER.email,
          emailVerified: true,
        })
        .onConflictDoUpdate({
          target: schema.user.id,
          set: { name: DEV_USER.name, email: DEV_USER.email },
        })
    },
  },
  {
    name: 'auth-free development workspace membership',
    run: async (db) => {
      await db
        .insert(schema.workspaceMemberships)
        .values({
          workspaceId: FIXTURE_WORKSPACE_ID,
          userId: DEV_USER.id,
          role: 'owner',
        })
        .onConflictDoUpdate({
          target: [
            schema.workspaceMemberships.workspaceId,
            schema.workspaceMemberships.userId,
          ],
          set: { role: 'owner' },
        })
    },
  },
  {
    name: 'auth-free development session',
    run: async (db) => {
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
      await db
        .insert(schema.session)
        .values({
          id: DEV_SESSION_ID,
          token: `${DEV_SESSION_ID}-token`,
          userId: DEV_USER.id,
          expiresAt,
        })
        .onConflictDoUpdate({
          target: schema.session.id,
          set: { userId: DEV_USER.id, expiresAt, updatedAt: new Date() },
        })
    },
  },
]

export const firstRunSteps: Array<SeedStep> = [
  ...fixtureSteps.filter(
    (step) =>
      step.name === 'auth-free development user' ||
      step.name === 'auth-free development session',
  ),
  {
    name: 'first workspace (empty, owned by the auth-free user)',
    run: async (db) => {
      const { workspaceId } = await bootstrapWorkspaceForUser(db, {
        id: DEV_USER.id,
        name: DEV_USER.name,
      })

      await db
        .insert(schema.userPreferences)
        .values({ userId: DEV_USER.id, activeWorkspaceId: workspaceId })
        .onConflictDoUpdate({
          target: schema.userPreferences.userId,
          set: { activeWorkspaceId: workspaceId },
        })
    },
  },
]

export const demoSteps: Array<SeedStep> = buildDemoSteps({
  workspaceId: FIXTURE_WORKSPACE_ID,
  userId: FIXTURE_USER_ID,
  devUserId: DEV_USER.id,
})

export function designDevSessionSteps(
  devUserId: string = DEV_USER.id,
): Array<SeedStep> {
  return [
    {
      name: 'design dev session workspace',
      run: async (db: ReturnType<typeof createDb>) => {
        const workspaceId = DESIGN_WORKSPACE_IDS.processDevelopment

        await joinDesignAsLead(db, devUserId)
        await db
          .insert(schema.userPreferences)
          .values({ userId: devUserId, activeWorkspaceId: workspaceId })
          .onConflictDoUpdate({
            target: schema.userPreferences.userId,
            set: { activeWorkspaceId: workspaceId },
          })
      },
    },
    {
      name: 'design fixture owner not a member',
      run: async (db: ReturnType<typeof createDb>) => {
        if (devUserId === FIXTURE_USER_ID) return
        await db
          .delete(schema.workspaceMemberships)
          .where(
            and(
              eq(
                schema.workspaceMemberships.workspaceId,
                DESIGN_WORKSPACE_IDS.processDevelopment,
              ),
              eq(schema.workspaceMemberships.userId, FIXTURE_USER_ID),
            ),
          )
      },
    },
  ]
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL

  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is required. Copy .env.example to .env.local.',
    )
  }

  const firstRun = process.argv.includes('--first-run')
  const withDemo = process.argv.includes('--demo')
  const withMonth = process.argv.includes('--month')
  const withDesign = process.argv.includes('--design')
  const withScale = process.argv.includes('--scale')

  const steps = [
    ...(firstRun ? firstRunSteps : fixtureSteps),
    ...(withDesign ? [...designSteps, ...designDevSessionSteps()] : []),
    ...(withDemo ? demoSteps : []),
    ...(withMonth ? monthSteps : []),
    ...(withScale
      ? [
          {
            name: 'scale: 10,000 experiments and 50,000 samples',
            run: async (db: ReturnType<typeof createDb>) => {
              const workspaceId = withDesign
                ? DESIGN_WORKSPACE_IDS.processDevelopment
                : FIXTURE_WORKSPACE_ID

              const projects = await db.$client.query<{ id: string }>(
                `SELECT id FROM api.projects
                  WHERE workspace_id = $1 AND archived_at IS NULL`,
                [workspaceId],
              )

              const members = await db.$client.query<{ user_id: string }>(
                `SELECT user_id FROM api.workspace_memberships
                  WHERE workspace_id = $1 AND role <> 'client_viewer'`,
                [workspaceId],
              )

              if (!projects.rows.length || !members.rows.length)
                throw new Error('--scale needs a workspace with a project')
              await seedScale(db.$client, {
                workspaceId,
                projectIds: projects.rows.map((r) => r.id),
                userIds: members.rows.map((r) => r.user_id),
              })
            },
          },
        ]
      : []),
  ]

  const db = createDb(databaseUrl)

  try {
    for (const step of steps) {
      await step.run(db)
      console.log(`seed: ${step.name}`)
    }
  } finally {
    await db.$client.end()
  }

  console.log(
    steps.length === 0
      ? 'Seed complete: no steps defined yet (schema lands with API-003).'
      : `Seed complete: ${steps.length} step(s) applied idempotently.`,
  )
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // oxlint-disable-next-line anti-slop/no-unknown-parameters
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
