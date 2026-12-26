import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { PAYLOAD_SCHEMA_VERSION, validateBlock } from '#/lib/blocks'
import { updateBlockPayload } from '#/lib/notebook-mutations'
import type { NotebookBlock } from '#/lib/notebook-data'

import {
  ALLOWED_MEDIA_TYPES,
  FILE_MAX_BYTES,
  isAllowedMediaType,
} from './file-policy'
import { formatFileSize } from './format-numbers'

export interface AttachFileArgs {
  blockId: string
  expectedBlockVersion: number

  projectId: string
  file: File
}

export interface AttachFileResult {
  block: NotebookBlock
  fileRecordId: string
  fileIdentifier: string
  displayName: string
  mediaType: string
  byteSize: number
}

export class AttachFileError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'oversize'
      | 'disallowed_type'
      | 'checksum_mismatch'
      | 'unauthenticated'
      | 'permission_denied'
      | 'not_found'
      | 'server_error',
  ) {
    super(message)
    this.name = 'AttachFileError'
  }
}

const PROJECT_UPLOAD_META = z.object({
  fileRecordId: z.string(),
  fileObjectId: z.string(),
  fileIdentifier: z.string().optional(),
})

const BLOCK_UPLOAD_META = z.object({
  fileRecordId: z.string(),
  fileIdentifier: z.string(),
  storageKey: z.string(),
  uploadUrl: z.string(),
  maxBytes: z.number(),
})

type FileBlockPayload = {
  fileVersion?: number
  fileRecordId: string
  fileIdentifier: string
  displayName: string
  mediaType: string
  byteSize: number
}

const REFUSAL_BODY = z.object({
  error: z.object({ code: z.string() }).optional(),
})

function mapStatusToError<Value>(
  status: number,

  body: Value,
): AttachFileError {
  const refusal = REFUSAL_BODY.safeParse(body)
  const code = refusal.success ? (refusal.data.error?.code ?? '') : ''

  if (status === 401)
    return new AttachFileError('Sign in to upload files.', 'unauthenticated')

  if (status === 403 || status === 404)
    return new AttachFileError(
      code === 'not_found'
        ? 'File not found in your workspace.'
        : 'Permission denied.',
      'permission_denied',
    )

  if (status === 409 && code === 'checksum_mismatch')
    return new AttachFileError(
      'The uploaded bytes do not match the declared checksum.',
      'checksum_mismatch',
    )

  return new AttachFileError(`Upload failed (${status}).`, 'server_error')
}

export function validateFileForUpload(
  file: File,
):
  | { ok: true; mediaType: string }
  | { ok: false; code: 'oversize' | 'disallowed_type'; message: string } {
  const mediaType = file.type || 'application/octet-stream'

  if (!isAllowedMediaType(mediaType)) {
    return {
      ok: false,
      code: 'disallowed_type',
      message: `Files of type "${mediaType}" are not allowed.`,
    }
  }

  if (file.size > FILE_MAX_BYTES) {
    return {
      ok: false,
      code: 'oversize',
      message: `File is ${formatFileSize(file.size)}; the limit is ${formatFileSize(FILE_MAX_BYTES)}.`,
    }
  }

  return { ok: true, mediaType }
}

export async function uploadProjectFile(args: {
  projectId: string
  file: File
}): Promise<{
  fileObjectId: string
  fileRecordId: string

  identifier: string
  displayName: string
}> {
  const checked = validateFileForUpload(args.file)

  if (!checked.ok) throw new AttachFileError(checked.message, checked.code)

  const authorizeRes = await fetch('/api/files/upload-authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId: args.projectId,
      displayName: args.file.name,
      mediaType: checked.mediaType,
      byteSize: args.file.size,
    }),
  })

  if (authorizeRes.status >= 400) {
    throw mapStatusToError(
      authorizeRes.status,
      await authorizeRes.json().catch(() => null),
    )
  }

  const meta = PROJECT_UPLOAD_META.parse(await authorizeRes.json())

  const uploadRes = await fetch(`/api/files/${meta.fileRecordId}/upload`, {
    method: 'PUT',
    headers: { 'content-type': checked.mediaType },
    body: args.file,
  })

  if (uploadRes.status >= 400) {
    throw mapStatusToError(
      uploadRes.status,
      await uploadRes.json().catch(() => null),
    )
  }

  return {
    fileObjectId: meta.fileObjectId,
    fileRecordId: meta.fileRecordId,
    identifier: meta.fileIdentifier ?? '',
    displayName: args.file.name,
  }
}

/** Stores a file in the project and gives back what its block holds. */
export async function uploadBlockFile(
  client: DataClient,
  args: { projectId: string; file: File },
): Promise<FileBlockPayload> {
  const checked = validateFileForUpload(args.file)

  if (!checked.ok) {
    throw new AttachFileError(checked.message, checked.code)
  }

  const mediaType = checked.mediaType

  const authorizeRes = await fetch('/api/files/upload-authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId: args.projectId,
      displayName: args.file.name,
      mediaType,
      byteSize: args.file.size,
    }),
  })

  if (authorizeRes.status >= 400) {
    throw mapStatusToError(
      authorizeRes.status,
      await authorizeRes.json().catch(() => null),
    )
  }

  const meta = BLOCK_UPLOAD_META.parse(await authorizeRes.json())

  const uploadRes = await fetch(`/api/files/${meta.fileRecordId}/upload`, {
    method: 'PUT',
    headers: { 'content-type': mediaType },
    body: args.file,
  })

  if (uploadRes.status >= 400) {
    throw mapStatusToError(
      uploadRes.status,
      await uploadRes.json().catch(() => null),
    )
  }

  const stored = await client
    .list<{ version: number }>(
      'file_objects',
      `?record_id=eq.${meta.fileRecordId}&select=version&order=version.desc&limit=1`,
    )
    .catch(() => [])

  const fileVersion = stored.at(0)?.version

  const payload: FileBlockPayload = {
    fileRecordId: meta.fileRecordId,
    fileIdentifier: meta.fileIdentifier,
    displayName: args.file.name,
    mediaType,
    byteSize: args.file.size,
  }

  if (fileVersion !== undefined) payload.fileVersion = fileVersion

  const validation = validateBlock({ type: 'file', payload })

  if (!validation.ok) {
    throw new AttachFileError(
      validation.errors.map((e) => e.message).join(' '),
      'server_error',
    )
  }

  return payload
}

export async function attachFileToBlock(
  client: DataClient,
  args: AttachFileArgs,
): Promise<AttachFileResult> {
  const payload = await uploadBlockFile(client, args)

  const block = await updateBlockPayload(client, {
    blockId: args.blockId,
    payload,
    expectedVersion: args.expectedBlockVersion,
    payloadSchemaVersion: PAYLOAD_SCHEMA_VERSION,
  })

  return {
    block,
    fileRecordId: payload.fileRecordId,
    fileIdentifier: payload.fileIdentifier,
    displayName: payload.displayName,
    mediaType: payload.mediaType,
    byteSize: payload.byteSize,
  }
}

export { ALLOWED_MEDIA_TYPES, FILE_MAX_BYTES }
