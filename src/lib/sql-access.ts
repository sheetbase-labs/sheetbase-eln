import { createServerFn } from '@tanstack/react-start'

export interface SqlConnection {
  host: string
  port: number
  database: string
}

export const sqlConnectionQueryKey = ['data-access', 'sql-connection'] as const

export function formatSqlUrl(
  connection: SqlConnection,
  username = '<username>',
): string {
  return `postgresql://${username}:<password>@${connection.host}:${connection.port}/${connection.database}`
}

export const getSqlConnectionFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SqlConnection | null> => {
    const [{ getRequestHeaders }, { getCurrentContext }] = await Promise.all([
      import('@tanstack/react-start/server'),
      import('#/lib/current-user'),
    ])

    const context = await getCurrentContext(getRequestHeaders())

    if (!context?.dataAccess) return null
    const { env } = await import('#/env.server')

    if (!env.SHEETBASE_SQL_HOST) return null

    return {
      host: env.SHEETBASE_SQL_HOST,
      port: env.SHEETBASE_SQL_PORT,
      database: env.SHEETBASE_SQL_DATABASE,
    }
  },
)
