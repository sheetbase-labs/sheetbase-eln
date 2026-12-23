import { t } from '#/copy'
import { ASSISTANCE_NOTE } from '#/lib/assist-explain'
import type { AssistExplanation, AssistPhrasing } from '#/lib/assist-explain'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Notice } from '#/components/ui/alert'

export function ExplainPanel({
  explanation,
  phrasing,
}: {
  explanation: AssistExplanation
  phrasing?: AssistPhrasing | null
}) {
  return (
    <Card
      render={<section />}
      tone="plain"
      padding="sm"
      aria-label={t('notebook.explainPanel.ariaLabel', {
        title: explanation.title,
      })}
      className="space-y-2 bg-surface-muted/20 text-caption"
    >
      <SectionHeading as="h4" level="small">
        {explanation.title}
      </SectionHeading>
      <p>{explanation.whatFailed}</p>
      <div className="space-y-1">
        <p className="font-medium text-fg-muted">
          {t('notebook.explainPanel.why')}
        </p>
        <ul className="space-y-1">
          {explanation.why.map((claim) => (
            <li key={`${claim.citation.label}:${claim.text}`}>
              <span>{claim.text}</span>{' '}
              <span className="text-fg-muted">[{claim.citation.label}]</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1">
        <p className="font-medium text-fg-muted">
          {t('notebook.explainPanel.howToResolve')}
        </p>
        <ul className="list-disc space-y-1 pl-4">
          {explanation.howTo.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </div>
      {phrasing ? (
        <Notice icon={false}>
          <blockquote className="m-0 space-y-1">
            <p className="font-medium text-fg-muted">
              {t('notebook.explainPanel.assistancePhrasingModelVerify', {
                model: phrasing.model,
              })}
            </p>
            <p>{phrasing.text}</p>
          </blockquote>
        </Notice>
      ) : null}
      <div className="space-y-1">
        <p className="font-medium text-fg-muted">
          {t('notebook.explainPanel.citedSources')}
        </p>
        <ul className="space-y-1">
          {explanation.citations.map((citation) => (
            <li
              key={`${citation.label}:${citation.detail}`}
              className="text-fg-muted"
            >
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
    </Card>
  )
}
