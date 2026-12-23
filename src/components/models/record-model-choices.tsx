import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { Textarea } from '#/components/ui/textarea'
import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import type { ModelMetadataPatch } from '#/lib/model-fields'
import type { RecordModelVersionDefinition } from '#/lib/record-model-versions'
import {
  createTermListFromField,
  fetchTermLists,
  keyFromLabel,
  termListKeys,
} from '#/lib/term-lists'
import type { SharedTermList } from '#/lib/term-lists'

type VersionField = RecordModelVersionDefinition['fields'][number]

type Patch = ModelMetadataPatch<VersionField>

const OWN = ''

function sharedListId(field: VersionField): string {
  const source = field.category_source

  return source?.kind === 'vocabulary' ? (source.vocabularyId ?? OWN) : OWN
}

function optionsFromList(
  list: SharedTermList,
): NonNullable<VersionField['options']> {
  return list.terms.map((term, index) => ({
    id: term.id,
    key: term.key,
    label: term.label,
    displayOrder: index + 1,
    lifecycle: term.lifecycle === 'active' ? 'active' : 'retired',
  }))
}

function useTermListChoices(workspaceId: string | null, client: DataClient) {
  return useQuery({
    queryKey: termListKeys.all(workspaceId ?? ''),
    queryFn: () => fetchTermLists(client, workspaceId ?? ''),
    enabled: Boolean(workspaceId),
  })
}

/**
 * Where a choice field gets its choices: typed here for this field only, or
 * from a list the whole lab shares. Scientists never see this; they pick from
 * the same menu either way.
 */
export function RecordModelChoices({
  field,
  workspaceId,
  published,
  onPatch,
  onChoices,
  client = notebookDataClient,
}: {
  client?: DataClient
  field: VersionField
  workspaceId: string | null
  /** The field already exists in a published version, so its choices can be copied into a list. */
  published: boolean
  onPatch: (patch: Patch) => void
  onChoices: (text: string) => void
}) {
  const queryClient = useQueryClient()
  const lists = useTermListChoices(workspaceId, client)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const available = (lists.data ?? []).filter((l) => l.lifecycle === 'active')
  const current = sharedListId(field)
  const chosen = available.find((list) => list.id === current) ?? null

  function pick(id: string) {
    setError(null)

    const list = available.find((item) => item.id === id)

    if (!list) {
      onPatch({ category_source: { kind: 'embedded' } })

      return
    }

    onPatch({
      category_source: { kind: 'vocabulary', vocabularyId: list.id },
      options: optionsFromList(list),
    })
  }

  async function share() {
    setBusy(true)
    setError(null)

    try {
      const made = await createTermListFromField(client, {
        definitionId: field.id,
        key: keyFromLabel(field.label),
        label: field.label,
      })

      await queryClient.invalidateQueries({
        queryKey: termListKeys.all(workspaceId ?? ''),
      })

      onPatch({
        category_source: { kind: 'vocabulary', vocabularyId: made.id },
      })
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('library.models.recordModelEdit.shareFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {available.length > 0 || current !== OWN ? (
        <Field
          label={t('library.models.recordModelEdit.choicesFrom')}
          hint={t('library.models.recordModelEdit.choicesFromHint')}
        >
          <Select
            aria-label={t('library.models.recordModelEdit.choicesFrom')}
            value={current}
            onChange={(event) => pick(event.target.value)}
          >
            <option value={OWN}>
              {t('library.models.recordModelEdit.thisFieldOnly')}
            </option>
            {available.map((list) => (
              <option key={list.id} value={list.id}>
                {list.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {current === OWN ? (
        <Field
          label={t('library.models.recordModelEdit.choices')}
          hint={t('library.models.recordModelEdit.oneChoicePerLine')}
        >
          <Textarea
            rows={5}
            value={(field.options ?? [])
              .filter((o) => o.lifecycle !== 'retired')
              .map((o) => o.label)
              .join('\n')}
            onChange={(event) => onChoices(event.target.value)}
          />
        </Field>
      ) : (
        <Muted>
          {chosen
            ? chosen.terms
                .filter((term) => term.lifecycle === 'active')
                .map((term) => term.label)
                .join(', ')
            : t('library.models.recordModelEdit.listUnavailable')}
        </Muted>
      )}
      {current === OWN && published && (field.options ?? []).length > 0 ? (
        <div>
          <Button
            size="sm"
            variant="quiet"
            disabled={busy}
            onClick={() => void share()}
          >
            {t('library.models.recordModelEdit.shareChoices')}
          </Button>
        </div>
      ) : null}
      {error ? <Muted role="alert">{error}</Muted> : null}
    </>
  )
}
