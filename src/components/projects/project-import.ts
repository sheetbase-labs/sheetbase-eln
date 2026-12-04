import { parseCsv } from '#/lib/plate-designer'
import { t } from '#/copy'

import type { ProjectDetailsInput } from './project-data'

type Option = { id: string; label: string }

export type ProjectImportRow = {
  line: number
  title: string
  input: ProjectDetailsInput | null

  problem: string | null
}

const COLUMN_NAMES = {
  name: 'title',
  title: 'title',
  project: 'title',
  client: 'client',
  modality: 'modality',
  stage: 'stage',
  lead: 'lead',
  started: 'started',
  'start date': 'started',
  agreement: 'agreement',
} as const

type ColumnKey = (typeof COLUMN_NAMES)[keyof typeof COLUMN_NAMES]

export type ProjectImportResult = {
  rows: ProjectImportRow[]
  missingName: boolean
}

function columnKey(name: string): ColumnKey | undefined {
  const key = name.trim().toLowerCase()

  return Object.entries(COLUMN_NAMES).find(([k]) => k === key)?.[1]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

function same(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function findOption(options: readonly Option[], text: string): Option | null {
  return (
    options.find(
      (o) =>
        same(o.label, text) ||
        o.label.split(' · ').some((part) => same(part, text)),
    ) ?? null
  )
}

export function parseProjectImport(
  text: string,
  clients: readonly Option[],
  members: readonly Option[],
): ProjectImportResult {
  const parsed = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''))
  const header = (parsed[0] ?? []).map(columnKey)

  if (!header.includes('title')) return { rows: [], missingName: true }

  const rows = parsed.slice(1).map((cells, index): ProjectImportRow => {
    const get = (key: ColumnKey): string => {
      const at = header.indexOf(key)

      return at === -1 ? '' : (cells[at] ?? '').trim()
    }

    const title = get('title')
    const line = index + 2
    const client = get('client')
    const lead = get('lead')
    const started = get('started')
    const clientOption = client ? findOption(clients, client) : null
    const leadOption = lead ? findOption(members, lead) : null

    const problem = !title
      ? t('projects.projectImport.problems.noName')
      : client && !clientOption
        ? t('projects.projectImport.problems.client', { client })
        : lead && !leadOption
          ? t('projects.projectImport.problems.lead', { lead })
          : started && !DATE.test(started)
            ? t('projects.projectImport.problems.date', { started })
            : null

    return {
      line,
      title,
      problem,
      input: problem
        ? null
        : {
            title,
            clientId: clientOption?.id ?? null,
            modality: get('modality') || null,
            stage: get('stage') || null,
            leadUserId: leadOption?.id ?? null,
            defaultReviewerUserId: null,
            agreementReference: get('agreement') || null,
            startedOn: started || null,
          },
    }
  })

  return { rows, missingName: false }
}
