export interface ExportField {
  id: string
  key: string
  label: string
  logicalType: string
  nullable: boolean

  unit: string | null
}

export interface ExportRow {
  rowId: string
  revision: number | string

  values: Record<string, unknown>
}

export function formatCell(field: ExportField, value: unknown): string {
  if (value === null || value === undefined) return ''

  if (field.logicalType === 'boolean') {
    if (value === true) return 'true'

    if (value === false) return 'false'
  }

  return String(value)
}

export function csvEscape(text: string, delimiter: string): string {
  if (
    text.includes('"') ||
    text.includes(delimiter) ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replaceAll('"', '""')}"`
  }

  return text
}

export function delimitedHeaderLine(
  fields: ExportField[],
  delimiter: string,
): string {
  return fields.map((f) => csvEscape(f.label, delimiter)).join(delimiter)
}

export function delimitedRowLine(
  fields: ExportField[],
  row: ExportRow,
  delimiter: string,
): string {
  return fields
    .map((f) => csvEscape(formatCell(f, row.values[f.id]), delimiter))
    .join(delimiter)
}
