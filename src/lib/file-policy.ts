import { z } from 'zod'

export const FILE_MAX_BYTES = 104_857_600

export const ALLOWED_MEDIA_TYPES: readonly string[] = [
  'text/csv',
  'text/plain',
  'application/json',
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/tiff',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/octet-stream',
]

export function isAllowedMediaType(mediaType: string): boolean {
  return ALLOWED_MEDIA_TYPES.includes(mediaType.toLowerCase())
}

export function isInlinePreviewableImage(mediaType: string): boolean {
  return mediaType.startsWith('image/') && !mediaType.startsWith('image/tiff')
}

const textMember = z.string().catch('')

const byteSizeMember = z.number().catch(-1)

const textOrNullMember = z.string().nullable().catch(null)

export interface PolicyViolation {
  field: 'mediaType' | 'byteSize' | 'displayName'
  message: string
}

export function validateUploadRequest(input: {
  displayName?: unknown
  mediaType?: unknown
  byteSize?: unknown
  checksum?: unknown
}):
  | { ok: true; value: AuthorizeInput }
  | { ok: false; violations: PolicyViolation[] } {
  const violations: PolicyViolation[] = []

  const displayName = textMember.parse(input.displayName).trim()

  if (displayName.length === 0 || displayName.length > 255) {
    violations.push({
      field: 'displayName',
      message: 'displayName is required and must be 1–255 characters',
    })
  }

  const mediaType = textMember.parse(input.mediaType).trim()

  if (!isAllowedMediaType(mediaType)) {
    violations.push({
      field: 'mediaType',
      message: 'mediaType is not in the allowed list (see ALLOWED_MEDIA_TYPES)',
    })
  }

  const requestedSize = byteSizeMember.parse(input.byteSize)
  const byteSize = requestedSize < 0 ? -1 : Math.floor(requestedSize)

  if (byteSize < 0 || byteSize > FILE_MAX_BYTES) {
    violations.push({
      field: 'byteSize',
      message: `byteSize must be an integer between 0 and ${FILE_MAX_BYTES}`,
    })
  }

  const checksum = textOrNullMember.parse(input.checksum)?.trim() ?? null

  if (checksum !== null && !/^[0-9a-f]{64}$/.test(checksum)) {
    violations.push({
      field: 'displayName',
      message: 'checksum must be a 64-character sha256 hex string when present',
    })
  }

  if (violations.length > 0) return { ok: false, violations }

  return {
    ok: true,
    value: {
      displayName,
      mediaType,
      byteSize,
      checksum: checksum ?? null,
    },
  }
}

export interface AuthorizeInput {
  displayName: string
  mediaType: string
  byteSize: number
  checksum: string | null
}
