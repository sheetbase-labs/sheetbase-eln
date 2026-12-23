import { t } from '#/copy'
import { useState } from 'react'

import { Textarea } from '#/components/ui/textarea'
import { Button } from '#/components/ui/button'
import { encodeSuggestion } from '#/lib/review-suggestion'
import { Card } from '#/components/ui/card'
import { Field } from '#/components/ui/input'

export function SuggestEditComposer({
  quote,
  onAdd,
  onCancel,
}: {
  quote: string
  onAdd: (body: string) => void
  onCancel: () => void
}) {
  const [replacement, setReplacement] = useState(quote)
  const [note, setNote] = useState('')

  const unchanged = replacement.trim() === quote.trim()

  return (
    <Card
      render={<form />}
      aria-label={t('projects.reviewRoom.suggestion.title')}
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()

        if (unchanged) return

        onAdd(encodeSuggestion({ quote, replacement, note }))
      }}
    >
      <p className="m-0 text-caption text-fg-muted">
        {t('projects.reviewRoom.suggestion.forTarget', { quote })}
      </p>
      <Field label={t('projects.reviewRoom.suggestion.replaceWith')}>
        <Textarea
          className="min-h-16"
          value={replacement}
          onChange={(event) => setReplacement(event.target.value)}
        />
      </Field>
      <p className="m-0 text-caption text-fg-muted">
        {t('projects.reviewRoom.suggestion.replaceHint')}
      </p>
      <Textarea
        aria-label={t('projects.reviewRoom.suggestion.note')}
        placeholder={t('projects.reviewRoom.suggestion.note')}
        rows={2}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={unchanged}>
          {t('projects.reviewRoom.suggestion.add')}
        </Button>
        <Button type="button" size="sm" variant="quiet" onClick={onCancel}>
          {t('projects.reviewRoom.suggestion.cancel')}
        </Button>
      </div>
    </Card>
  )
}
