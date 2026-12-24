import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'

import { SharedListWorkspace } from '#/components/models/shared-list-workspace'
import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import type { FieldOption } from '#/lib/field-definition'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  columnMatchesList,
  fetchTermLists,
  termListKeys,
} from '#/lib/term-lists'
import type { SharedTermList } from '#/lib/term-lists'

const OWN = ''

/**
 * Where a choice column gets its choices: typed for this column only, or a
 * list the whole lab shares. Scientists never see this control; they pick from
 * the same menu either way.
 */
export function SharedListSelect({
  listId,
  options,
  disabled = false,
  allowOwn = true,
  workspaceId,
  client = notebookDataClient,
  onPick,
}: {
  /** The list the column uses now, if any. */
  listId: string | null
  /** The column's current options, to tell when the list has moved on. */
  options: readonly Pick<FieldOption, 'id' | 'label' | 'lifecycle'>[]
  disabled?: boolean
  /** Offer "This column only". A new sheet column has to name a list. */
  allowOwn?: boolean
  workspaceId?: string | null
  client?: DataClient
  onPick: (list: SharedTermList | null) => void
}) {
  const fromContext = useContext(SharedListWorkspace)
  const workspace = workspaceId ?? fromContext

  const lists = useQuery({
    queryKey: termListKeys.all(workspace ?? ''),
    queryFn: () => fetchTermLists(client, workspace ?? ''),
    enabled: Boolean(workspace),
  })

  const available = (lists.data ?? []).filter(
    (list) => list.lifecycle === 'active' || list.id === listId,
  )

  const chosen = available.find((list) => list.id === listId) ?? null

  if (available.length === 0 && !listId) {
    return allowOwn ? null : (
      <Muted>{t('library.models.sharedListSelect.none')}</Muted>
    )
  }

  return (
    <>
      <Field
        label={t('library.models.sharedListSelect.label')}
        hint={t('library.models.sharedListSelect.hint')}
      >
        <Select
          aria-label={t('library.models.sharedListSelect.label')}
          disabled={disabled}
          value={listId ?? OWN}
          onChange={(event) =>
            onPick(
              available.find((list) => list.id === event.target.value) ?? null,
            )
          }
        >
          {allowOwn ? (
            <option value={OWN}>
              {t('library.models.sharedListSelect.own')}
            </option>
          ) : (
            <option value={OWN} disabled>
              {t('library.models.sharedListSelect.pick')}
            </option>
          )}
          {available.map((list) => (
            <option key={list.id} value={list.id}>
              {list.label}
            </option>
          ))}
        </Select>
      </Field>
      {allowOwn && chosen && !columnMatchesList(chosen, options) ? (
        <div>
          <Button
            size="sm"
            variant="quiet"
            disabled={disabled}
            onClick={() => onPick(chosen)}
          >
            {t('library.models.sharedListSelect.update')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
