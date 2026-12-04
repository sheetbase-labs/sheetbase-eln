import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

import { readAuthMethods } from '#/lib/auth-methods'

export interface GoLiveStatus {
  signIn: {
    open: boolean
    methods: string[]
  }
  email: { configured: boolean }
  backup: {
    source: 'app' | 'folder' | 'host' | 'none'
    lastBackupAt: string | null

    unreadable: boolean

    app?: {
      enabled: boolean
      frequency: 'daily' | 'weekly'

      late: boolean

      lastFailedAt: string | null
      lastFailure: string | null

      separate: boolean
    }
  }
}

const latestBackup = z.object({ finishedAt: z.iso.datetime() })

export async function readBackupStatus(
  env: Record<string, string | undefined> = process.env,
): Promise<GoLiveStatus['backup']> {
  const dir = env.SHEETBASE_BACKUP_DIR

  if (dir) {
    try {
      const raw = await readFile(join(dir, 'latest.json'), 'utf8')
      const parsed = latestBackup.parse(JSON.parse(raw))

      return {
        source: 'folder',
        lastBackupAt: parsed.finishedAt,
        unreadable: false,
      }
    } catch {
      return { source: 'folder', lastBackupAt: null, unreadable: true }
    }
  }

  if (env.SHEETBASE_BACKUPS_BY_HOST === 'true') {
    return { source: 'host', lastBackupAt: null, unreadable: false }
  }

  return { source: 'none', lastBackupAt: null, unreadable: false }
}

export async function readGoLive(
  env: Record<string, string | undefined> = process.env,
): Promise<GoLiveStatus> {
  const methods = readAuthMethods(env)

  const names = [
    ...(methods.github ? ['GitHub'] : []),
    ...(methods.oidc ? [methods.oidc.name] : []),
    ...(methods.saml ? [methods.saml.name] : []),
    ...(methods.emailLink ? ['Email link'] : []),
  ]

  return {
    signIn: { open: env.SHEETBASE_DEV_AUTH_FREE === 'true', methods: names },
    email: { configured: Boolean(env.SMTP_HOST) },
    backup: await readBackupStatus(env),
  }
}
