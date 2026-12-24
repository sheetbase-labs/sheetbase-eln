/**
 * The lasting web address of a record.
 *
 * It is built from the record's id alone, so renaming, moving or archiving a
 * record never changes it. The same address is a page for a person and, for a
 * tool that asks for data, the record as JSON or JSON-LD.
 */

const UUID =
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

const ADDRESS_PATH = new RegExp(`^/records/(${UUID})/?$`)

export type RecordDataFormat = 'json' | 'jsonld'

export function recordAddress(publicUrl: string, recordId: string): string {
  return `${publicUrl.replace(/\/+$/, '')}/records/${recordId.toLowerCase()}`
}

/** The record id when the path is exactly a record address, else null. */
export function recordIdFromAddressPath(pathname: string): string | null {
  const match = ADDRESS_PATH.exec(pathname)

  return match ? match[1].toLowerCase() : null
}

/**
 * Whether an Accept header asks for the record as data. A browser lists HTML
 * first and keeps getting the page; a tool that names JSON or JSON-LD before
 * HTML (or without it) gets data. `*` alone keeps the page.
 */
export function dataFormatFromAccept(
  accept: string | null,
): RecordDataFormat | null {
  if (!accept) return null

  const ranges = accept
    .split(',')
    .map((part, index) => {
      const [type, ...params] = part.trim().toLowerCase().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      const weight = q ? Number(q.slice(2)) : 1

      return { type: type.trim(), weight, index }
    })
    .filter((range) => range.type && Number.isFinite(range.weight))
    .filter((range) => range.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)

  for (const range of ranges) {
    if (range.type === 'text/html' || range.type === 'application/xhtml+xml')
      return null

    if (range.type === 'application/ld+json') return 'jsonld'

    if (range.type === 'application/json') return 'json'
  }

  return null
}

export const JSONLD_CONTENT_TYPE = 'application/ld+json; charset=utf-8'

export const JSON_CONTENT_TYPE = 'application/json; charset=utf-8'
