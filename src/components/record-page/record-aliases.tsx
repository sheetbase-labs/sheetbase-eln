import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Chip } from '#/components/ui/chip'
import { Input } from '#/components/ui/input'
import { InspectorSection } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  addRecordAlias,
  aliasKeys,
  fetchRecordAliases,
  removeRecordAlias,
} from '#/lib/record-aliases'
import { useHasCapability } from '#/lib/use-capability'

const client = notebookDataClient

/** A record's other names (supplier codes, old IDs). Scanning finds the record by any of them. */
export function RecordAliases({ recordId }: { recordId: string }) {
  const queryClient = useQueryClient()
  const canEdit = useHasCapability('record.create')
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState(false)

  const aliases = useQuery({
    queryKey: aliasKeys.record(recordId),
    queryFn: () => fetchRecordAliases(client, recordId),
    staleTime: 10_000,
  })

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: aliasKeys.record(recordId) })

  const failed = (e: Error) =>
    toast.error(e.message || t('notebook.recordPage.aliases.couldNotChange'))

  const add = useMutation({
    mutationFn: (alias: string) => addRecordAlias(client, recordId, alias),
    onSuccess: (_, alias) => {
      setDraft('')
      void refresh()
      toast.success(t('notebook.recordPage.aliases.added', { alias }))
    },
    onError: failed,
  })

  const remove = useMutation({
    mutationFn: (alias: string) => removeRecordAlias(client, recordId, alias),
    onSuccess: (_, alias) => {
      void refresh()
      toast.success(t('notebook.recordPage.aliases.removed', { alias }))
    },
    onError: failed,
  })

  const names = aliases.data ?? []

  // The names section waits for the names, so the add field never swaps for the
  // "Add another name" button under someone who is already typing in it.
  if (aliases.isPending) return null

  if (!canEdit && names.length === 0) return null

  return (
    <InspectorSection title={t('notebook.recordPage.aliases.title')}>
      <div className="flex flex-col gap-2" data-record-aliases>
        {names.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {names.map((alias) => (
              <li key={alias}>
                {canEdit ? (
                  <Chip
                    variant="remove"
                    removeLabel={t('notebook.recordPage.aliases.remove', {
                      alias,
                    })}
                    onRemove={() => remove.mutate(alias)}
                  >
                    {alias}
                  </Chip>
                ) : (
                  <Badge variant="kind">{alias}</Badge>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {canEdit && names.length === 0 && !adding ? (
          <Button
            variant="quiet"
            size="sm"
            className="self-start"
            onClick={() => setAdding(true)}
          >
            {t('notebook.recordPage.aliases.addAnother')}
          </Button>
        ) : canEdit ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()

              if (draft.trim() && !add.isPending) add.mutate(draft)
            }}
          >
            <Input
              autoFocus={adding}
              aria-label={t('notebook.recordPage.aliases.add')}
              placeholder={t('notebook.recordPage.aliases.placeholder')}
              value={draft}
              maxLength={120}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!draft.trim() || add.isPending}
            >
              {t('notebook.recordPage.aliases.add')}
            </Button>
          </form>
        ) : null}
      </div>
    </InspectorSection>
  )
}
