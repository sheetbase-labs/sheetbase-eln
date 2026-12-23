import { t } from '#/copy'

import { LinkedText } from '#/components/ui/linked-text'
import { parseSuggestion } from '#/lib/review-suggestion'

export function SuggestionBody({ body }: { body: string }) {
  const suggestion = parseSuggestion(body)

  if (!suggestion) return <LinkedText text={body} />

  return (
    <span className="flex flex-col gap-1.5">
      <span className="text-caption font-medium text-fg-muted">
        {t('projects.reviewRoom.suggestion.title')}
      </span>
      <span className="block rounded-md bg-surface-muted px-2 py-1.5 text-prose leading-6">
        <del className="block text-fg-muted line-through decoration-fg-muted/60">
          {suggestion.quote}
        </del>
        <ins className="block text-fg no-underline">
          {suggestion.replacement || t('projects.reviewRoom.suggestion.remove')}
        </ins>
      </span>
      {suggestion.note ? (
        <span className="block whitespace-pre-wrap">
          <LinkedText text={suggestion.note} />
        </span>
      ) : null}
    </span>
  )
}
