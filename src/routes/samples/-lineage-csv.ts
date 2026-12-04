import { downloadTextFile } from '#/lib/download'

export interface LineageCsvRow {
  identifier: string
  title: string | null
  relation: string | null
  status: string | null
}

export function downloadLineageCsv(
  identifier: string,
  rows: LineageCsvRow[],
): boolean {
  if (rows.length === 0) return false

  const lines = rows.map((row) =>
    [row.identifier, row.title, row.relation, row.status]
      .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
      .join(','),
  )

  downloadTextFile(
    `${identifier}-lineage.csv`,
    ['sample,title,relation,status', ...lines].join('\n'),
    'text/csv',
  )

  return true
}
