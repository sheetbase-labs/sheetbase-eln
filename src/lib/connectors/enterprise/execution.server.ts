import { z } from 'zod'
import type { DataClient } from '#/lib/data-client'
import { env } from '#/env.server'
import { hasCapability } from '#/lib/capability'
import { mintPostgrestToken } from '#/lib/postgrest-token'
import {
  postgrestInsert,
  postgrestPatch,
  postgrestRpc,
  postgrestSelect,
} from '#/lib/request-auth'
import { ConnectorExecutionError, boundedErrorMessage } from './errors'

export interface ConnectorExecutionContext {
  userId: string
  workspaceId: string

  token: string

  client: DataClient
}

export function createServerDataClient(token: string): DataClient {
  async function rpc<T>(
    name: string,
    args: Parameters<DataClient['rpc']>[1],
  ): Promise<T> {
    const { status, body } = await postgrestRpc<T>(name, args, token)

    if (status >= 400) {
      const error = z.object({ message: z.unknown() }).safeParse(body)

      const message = error.success
        ? z.coerce.string().parse(error.data.message)
        : `RPC ${name} failed.`

      throw new Error(message)
    }

    // SAFETY: This generic DataClient forwards the caller-selected RPC shape after rejecting HTTP failures; resource owners decode their own payloads.
    return body as T
  }

  return {
    list: async <T>(resource: string, query = ''): Promise<T[]> => {
      const { status, body } = await postgrestSelect<T[]>(
        resource,
        query.replace(/^\?/, ''),
        token,
      )

      if (status >= 400) {
        throw new Error(`${resource} query failed (${status}).`)
      }

      // SAFETY: The caller selects T for this generic table transport; failed HTTP responses are rejected above and resource owners decode the payload.
      return body as T[]
    },
    count: async (resource: string, query = ''): Promise<number> => {
      const rows = await createServerDataClient(
        token,
      ).list<z.core.util.JSONType>(resource, query)

      return rows.length
    },
    rpc,
    insert: async <T>(
      resource: string,
      row: Parameters<DataClient['insert']>[1],
    ): Promise<T> => {
      const { status, body } = await postgrestInsert<T>(resource, row, token)

      if (status >= 400) {
        throw new Error(`${resource} insert failed (${status}).`)
      }

      // SAFETY: Successful insert responses retain the caller-selected DataClient result shape; resource-specific decoding stays with the owner.
      return body as T
    },
    patch: async <T>(
      resource: string,
      query: string,
      row: Parameters<DataClient['patch']>[2],
    ): Promise<T[]> => {
      const { status, body } = await postgrestPatch<T[]>(
        resource,
        query.replace(/^\?/, ''),
        row,
        token,
      )

      if (status >= 400) throw new Error(`${resource} update failed.`)

      // SAFETY: Successful patch responses retain the caller-selected DataClient row shape; resource-specific decoding stays with the owner.
      return body as T[]
    },
    remove: async () => {
      throw new Error('Connector execution never deletes rows directly.')
    },
  }
}

export async function resolveConnectorExecutionContext(input: {
  userId: string
  sessionId: string
  workspaceId: string
  role: string
}): Promise<ConnectorExecutionContext> {
  if (!input.workspaceId) {
    throw new ConnectorExecutionError('forbidden', 'No workspace selected.')
  }

  if (!hasCapability(input.role, 'record.create')) {
    throw new ConnectorExecutionError(
      'forbidden',
      'Your workspace role cannot execute integrations.',
    )
  }

  const token = await mintPostgrestToken(env.PGRST_JWT_SECRET, {
    userId: input.userId,
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
  })

  return {
    userId: input.userId,
    workspaceId: input.workspaceId,
    token,
    client: createServerDataClient(token),
  }
}

export { boundedErrorMessage }

export { ConnectorExecutionError }
