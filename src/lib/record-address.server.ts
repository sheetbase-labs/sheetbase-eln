import { env } from '#/env.server'
import { answerRecordAddress } from '#/lib/record-address-handler'
import type { RecordDataFormat } from '#/lib/record-address'
import {
  postgrestRpc,
  postgrestSelect,
  realSessionAuthDeps,
  resolvePersonalAuth,
} from '#/lib/request-auth'

/** The record at its address, for the request middleware. */
export function handleRecordAddress(
  request: Request,
  recordId: string,
  format: RecordDataFormat,
): Promise<Response> {
  return answerRecordAddress(request, recordId, format, {
    publicUrl: env.BETTER_AUTH_URL,
    authenticate: (headers) =>
      resolvePersonalAuth(headers, 'projects:read', realSessionAuthDeps),
    select: postgrestSelect,
    rpc: postgrestRpc,
  })
}
