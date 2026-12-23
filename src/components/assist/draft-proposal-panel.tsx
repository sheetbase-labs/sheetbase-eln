import { t } from '#/copy'
import { ASSISTANCE_NOTE } from '#/lib/assist-explain'
import type { AssistPhrasing } from '#/lib/assist-explain'
import type { AssistDraftProposal } from '#/lib/assist-drafts'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Notice } from '#/components/ui/alert'

export function DraftProposalPanel({
  proposal,
  phrasing,
  acceptLabel,
  accepting,
  onAccept,
  onDiscard,
}: {
  proposal: AssistDraftProposal
  phrasing?: AssistPhrasing | null
  acceptLabel?: string
  accepting?: boolean
  onAccept: () => void
  onDiscard: () => void
}) {
  return (
    <Card
      render={<section />}
      tone="plain"
      padding="sm"
      aria-label={t('notebook.draftProposalPanel.ariaLabel', {
        title: proposal.title,
      })}
      className="space-y-2 bg-surface-muted/20 text-caption"
    >
      <Notice
        icon={false}
        role="note"
        aria-label={t('notebook.draftProposalPanel.ariaLabelGeneratedDraft')}
        className="font-medium"
      >
        {proposal.marking.badge}
      </Notice>
      <SectionHeading as="h4" level="small">
        {proposal.title}
      </SectionHeading>
      <p>{proposal.summary}</p>
      <ProposalPreview proposal={proposal} />
      {phrasing ? (
        <Notice icon={false}>
          <blockquote className="m-0 space-y-1">
            <p className="font-medium text-fg-muted">
              {t('notebook.draftProposalPanel.assistancePhrasingModelVerify', {
                model: phrasing.model,
              })}
            </p>
            <p>{phrasing.text}</p>
          </blockquote>
        </Notice>
      ) : null}
      <div className="space-y-1">
        <p className="font-medium text-fg-muted">
          {t('notebook.draftProposalPanel.citedSources')}
        </p>
        <ul className="space-y-1">
          {proposal.citations.map((citation) => (
            <li key={citation.label} className="text-fg-muted">
              <span className="font-mono">[{citation.label}]</span>{' '}
              {citation.detail}
              {citation.deepLink ? (
                <>
                  {' '}
                  <span className="font-mono">{citation.deepLink}</span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-fg-muted">{ASSISTANCE_NOTE}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={accepting} onClick={onAccept}>
          {acceptLabel ?? defaultAcceptLabel(proposal)}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={accepting}
          onClick={onDiscard}
        >
          {t('common.actions.discard')}
        </Button>
      </div>
    </Card>
  )
}

function defaultAcceptLabel(proposal: AssistDraftProposal): string {
  switch (proposal.kind) {
    case 'notebook_text':
      return t('notebook.draftProposalPanel.acceptInsertBlock')
    case 'import_mapping':
      return t('notebook.draftProposalPanel.acceptApplyMapping')
    case 'chart_config':
      return t('notebook.draftProposalPanel.acceptLoadSpec')
  }
}

function ProposalPreview({ proposal }: { proposal: AssistDraftProposal }) {
  switch (proposal.kind) {
    case 'notebook_text':
      return (
        <div className="space-y-1">
          <p className="font-medium text-fg-muted">
            {t('notebook.draftProposalPanel.draftPreviewRichText')}
          </p>
          <Notice icon={false} className="whitespace-pre-wrap">
            {proposal.draftText}
          </Notice>
        </div>
      )
    case 'import_mapping':
      return (
        <div className="space-y-1">
          <p className="font-medium text-fg-muted">
            {t('notebook.draftProposalPanel.mappingPreviewMappedcountMapped', {
              mappedCount: proposal.mappedCount,
              ignoredCount: proposal.ignoredCount,
            })}
          </p>
          <ul className="space-y-1">
            {proposal.suggestions.map((suggestion) => (
              <li key={suggestion.source}>
                <span className="font-mono">{suggestion.source}</span>
                {' → '}
                {suggestion.mapping.kind === 'field' ? (
                  <span className="font-mono">
                    {suggestion.mapping.field.label}
                  </span>
                ) : (
                  <span className="text-fg-muted">ignored</span>
                )}{' '}
                <span className="text-fg-muted">
                  [{suggestion.confidence}] {suggestion.reason}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'chart_config':
      return (
        <div className="space-y-1">
          <p className="font-medium text-fg-muted">
            {t('notebook.draftProposalPanel.chartPreviewType', {
              type: proposal.spec.type,
            })}
          </p>
          <Notice icon={false}>
            {t('notebook.draftProposalPanel.chartAxes', {
              x: proposal.spec.fields.x?.fieldId ?? 'none',
              fieldId: proposal.spec.fields.y.fieldId,
              datasets: proposal.spec.datasets
                .map((d) => d.datasetId)
                .join(', '),
            })}
          </Notice>
          <ul className="list-disc space-y-1 pl-4">
            {proposal.rationale.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )
  }
}
