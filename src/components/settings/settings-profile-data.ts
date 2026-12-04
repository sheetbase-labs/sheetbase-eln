import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

const MAX_NAME_LENGTH = 120

export const updateProfileNameFn = createServerFn({ method: 'POST' })
  .validator(z.object({ name: z.string().catch('') }))
  .handler(async ({ data }): Promise<{ name: string }> => {
    const name = data.name.trim()

    if (!name) throw new Error('Enter your full name.')

    if (name.length > MAX_NAME_LENGTH) {
      throw new Error(
        `Use ${MAX_NAME_LENGTH} characters or fewer for your name.`,
      )
    }

    const [
      { getRequestHeaders },
      { getCurrentContext },
      { isDevAuthFreeEnabled },
    ] = await Promise.all([
      import('@tanstack/react-start/server'),
      import('#/lib/current-user'),
      import('#/lib/auth'),
    ])

    const headers = getRequestHeaders()
    const context = await getCurrentContext(headers)

    if (!context) {
      throw new Error(
        'Your session has ended. Sign in again to change your name.',
      )
    }

    if (isDevAuthFreeEnabled()) {
      const { eq } = await import('drizzle-orm')
      const { db } = await import('#/db/client.server')
      const { user } = await import('#/db/schema')

      const updated = await db
        .update(user)
        .set({ name, updatedAt: new Date() })
        .where(eq(user.id, context.user.id))
        .returning({ name: user.name })

      if (!updated[0]) {
        throw new Error(
          'Your account row is missing, so the name was not saved.',
        )
      }

      return { name: updated[0].name }
    }

    const { auth } = await import('#/lib/auth')
    await auth.api.updateUser({ body: { name }, headers })

    return { name }
  })
