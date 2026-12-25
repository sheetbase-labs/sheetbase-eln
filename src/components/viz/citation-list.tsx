import { Link } from '@tanstack/react-router'

import { t } from '#/copy'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import type { AnalysisViewCitation } from '#/lib/analysis-studio-data'
import { formatDate } from '#/lib/format-date'

export interface CitationListProps {
  citations: AnalysisViewCitation[]
  loading?: boolean
  error?: string | null

  emptyBody?: string
}

function citationState(citation: AnalysisViewCitation) {
  if (citation.signed)
    return { tone: 'ok', label: t('data.citationList.signed') } satisfies {
      tone: Tone
      label: string
    }

  if (citation.locked)
    return { tone: 'warn', label: t('data.citationList.locked') } satisfies {
      tone: Tone
      label: string
    }

  return { tone: 'draft', label: t('data.citationList.draft') } satisfies {
    tone: Tone
    label: string
  }
}

// A list, not a table: it always sits in a side panel, where a table is cut off.
function CitationRows({ citations }: { citations: AnalysisViewCitation[] }) {
  return (
    <ul
      aria-label={t('data.citationList.ariaRecordsCitingAnalysis')}
      className="m-0 flex list-none flex-col gap-3 p-0"
    >
      {citations.map((citation) => {
        const state = citationState(citation)

        return (
          <li key={citation.linkId} className="flex flex-col gap-0.5">
            <Link
              to="/records/$recordId"
              params={{ recordId: citation.sourceRecordId }}
              className="text-body text-link"
            >
              <span className="mono">{citation.identifier}</span>{' '}
              {citation.title}
            </Link>
            <span className="flex items-center gap-2 text-label text-fg-muted">
              <Status tone={state.tone}>{state.label}</Status>
              <span title={t('data.citationList.cited')}>
                {formatDate(citation.linkedAt)}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function CitationList({
  citations,
  loading = false,
  error = null,
  emptyBody = t('data.citationList.recordCitesAnalysisYet'),
}: CitationListProps) {
  if (loading) {
    return (
      <p role="status" className="text-label text-fg-muted">
        {t('data.citationList.readingCitations')}
      </p>
    )
  }

  if (error) {
    return (
      <p role="alert" className="text-label text-warning-text">
        {t('data.citationList.citationsCouldRead', { error })}
      </p>
    )
  }

  if (citations.length === 0) {
    return (
      <p className="text-label text-fg-muted" data-citations-empty>
        {emptyBody}
      </p>
    )
  }

  return <CitationRows citations={citations} />
}
