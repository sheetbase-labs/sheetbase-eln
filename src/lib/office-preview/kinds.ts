export type PreviewKind = 'document' | 'sheet' | 'csv' | 'slides' | 'pdf'

const BY_MEDIA_TYPE = {
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'document',
  'application/vnd.oasis.opendocument.text': 'document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheet',
  'application/vnd.oasis.opendocument.spreadsheet': 'sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'slides',
  'application/vnd.oasis.opendocument.presentation': 'slides',
} satisfies Record<string, PreviewKind>

const BY_EXTENSION = {
  pdf: 'pdf',
  csv: 'csv',
  docx: 'document',
  odt: 'document',
  xlsx: 'sheet',
  ods: 'sheet',
  pptx: 'slides',
  odp: 'slides',
} satisfies Record<string, PreviewKind>

function lookup(
  table: Record<string, PreviewKind>,
  key: string,
): PreviewKind | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

export function previewKindOf(
  mediaType: string,
  name: string,
): PreviewKind | null {
  const byType = lookup(BY_MEDIA_TYPE, mediaType.trim().toLowerCase())

  if (byType) return byType
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]

  return (extension ? lookup(BY_EXTENSION, extension) : undefined) ?? null
}

export const PREVIEW_AUTO_BYTES = 8 * 1024 * 1024

export const PREVIEW_MAX_BYTES = 40 * 1024 * 1024

export const PREVIEW_UNZIP_MAX_BYTES = 128 * 1024 * 1024

export function isOpenDocument(mediaType: string, name: string): boolean {
  return (
    mediaType.includes('opendocument') || /\.(odt|ods|odp)$/i.test(name.trim())
  )
}
