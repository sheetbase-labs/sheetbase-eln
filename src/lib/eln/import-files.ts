import type { SessionAuthContext } from '../request-auth'
import {
  generateStorageKey,
  getObjectStorage,
  newFileObjectId,
} from '../file-storage'
import type { ObjectStorage } from '../file-storage'
import { persistExtractedFileText } from '../file-routes'
import {
  afterUpload,
  refuseUploadIfAsked,
} from '../extensions/upload-hooks.server'
import { env } from '#/env.server'
import type { ElnRoutesIo } from './routes'
import type { ImportedFile } from './eln-import'

export interface StoredImportFile {
  fileRecordId: string
  fileIdentifier: string
  displayName: string
  mediaType: string
  byteSize: number
}

export type StoreImportFileResult =
  { ok: true; file: StoredImportFile } | { ok: false; reason: string }

interface UploadRow {
  record_id: string
  identifier: string
}

function firstRow(body: unknown): UploadRow | undefined {
  const row: unknown = Array.isArray(body) ? body[0] : body

  if (
    typeof row === 'object' &&
    row !== null &&
    'record_id' in row &&
    'identifier' in row &&
    typeof row.record_id === 'string' &&
    typeof row.identifier === 'string'
  )
    return { record_id: row.record_id, identifier: row.identifier }

  return undefined
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
}

/**
 * Stores one imported file the same way an upload does: a file record in the
 * project, the bytes in object storage, then the version is finalised so the
 * file is searchable and downloadable like any other.
 */
export async function storeImportedFile(
  file: ImportedFile,
  projectId: string,
  context: SessionAuthContext,
  request: Request,
  io: ElnRoutesIo,
  storage: ObjectStorage = getObjectStorage(),
): Promise<StoreImportFileResult> {
  const fileObjectId = newFileObjectId()
  const storageKey = generateStorageKey(context.workspaceId, fileObjectId)

  const created = await io.postgrestRpc(
    'create_file_upload',
    {
      p_project_id: projectId,
      p_display_name: file.name,
      p_media_type: file.mediaType,
      p_byte_size: file.bytes.length,
      p_storage_key: storageKey,
      p_checksum: file.sha256,
      p_storage_backend: env.FILE_STORAGE_BACKEND,
      p_file_object_id: fileObjectId,
    },
    context.token,
  )

  const row = created.status < 400 ? firstRow(created.body) : undefined

  if (!row) return { ok: false, reason: 'could not create the file record' }

  const candidateKey = generateStorageKey(context.workspaceId, fileObjectId)

  const put = await storage
    .putStream(candidateKey, streamOf(file.bytes), file.bytes.length)
    .catch(() => null)

  if (!put || put.checksum !== file.sha256)
    return { ok: false, reason: 'the bytes could not be stored' }

  const hookArgs = {
    token: context.token,
    fileRecordId: row.record_id,
    displayName: file.name,
    mediaType: file.mediaType,
    byteSize: file.bytes.length,
    checksum: put.checksum,
    storage,
    storageKey: candidateKey,
  }

  const refused = await refuseUploadIfAsked(hookArgs)

  if (refused) {
    await storage.delete(candidateKey)

    return { ok: false, reason: `${refused.plugin}: ${refused.message}` }
  }

  const finalize = await io.postgrestRpc(
    'finalize_file_upload',
    {
      p_file_id: fileObjectId,
      p_expected_version: 1,
      p_expected_storage_key: storageKey,
      p_new_storage_key: candidateKey,
      p_byte_size: put.byteSize.toString(),
      p_checksum: put.checksum,
    },
    context.token,
  )

  if (finalize.status >= 400) {
    await storage.delete(candidateKey)

    return { ok: false, reason: 'the file could not be finalised' }
  }

  await storage.delete(storageKey)
  await persistExtractedFileText(
    storage,
    candidateKey,
    file.mediaType,
    fileObjectId,
    context.token,
    request,
    file.name,
  )
  void afterUpload(hookArgs)

  return {
    ok: true,
    file: {
      fileRecordId: row.record_id,
      fileIdentifier: row.identifier,
      displayName: file.name,
      mediaType: file.mediaType,
      byteSize: file.bytes.length,
    },
  }
}
