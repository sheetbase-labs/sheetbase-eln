const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

const RESETTABLE_DATABASES = /^sheetbase(_test)?$/

export interface ResettableTarget {
  databaseName: string

  maintenanceUrl: string
}

export function parseResettableDatabaseUrl(url: string): ResettableTarget {
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`DATABASE_URL is not a valid URL: ${url}`)
  }

  if (!parsed.hostname || !LOCAL_HOSTNAMES.has(parsed.hostname)) {
    throw new Error(
      `Refusing to reset a non-local database (host "${parsed.hostname || '(none)'}"). ` +
        'Reset is only allowed against localhost.',
    )
  }

  const databaseName = parsed.pathname.replace(/^\//, '')

  if (!RESETTABLE_DATABASES.test(databaseName)) {
    throw new Error(
      `Refusing to reset database "${databaseName}". ` +
        'Only local sheetbase development and test databases may be reset.',
    )
  }

  const maintenance = new URL(parsed.toString())
  maintenance.pathname = '/postgres'

  return { databaseName, maintenanceUrl: maintenance.toString() }
}
