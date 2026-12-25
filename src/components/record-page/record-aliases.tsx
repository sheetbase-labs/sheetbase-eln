import { use, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { IconName } from '#/components/icons/icon-map'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Chip } from '#/components/ui/chip'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { Field, Input } from '#/components/ui/input'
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

import { RecordAliasContext } from './record-alias-context'

const client = notebookDataClient

const failed = (error: Error) =>
  toast.error(error.message || t('notebook.recordPage.aliases.couldNotChange'))

/**
 * A record's other names (supplier codes, old IDs). Scanning finds the record
 * by any of them. Nothing shows until there is one: adding the first is in the
 * page's ⋯ menu.
 */
export function RecordAliases({ recordId }: { recordId: string }) {
  const queryClient = useQueryClient()
  const canEdit = useHasCapability('record.create')
  const [adding, setAdding] = useState(false)

  const aliases = useQuery({
    queryKey: aliasKeys.record(recordId),
    queryFn: () => fetchRecordAliases(client, recordId),
    staleTime: 10_000,
  })

  const remove = useMutation({
    mutationFn: (alias: string) => removeRecordAlias(client, recordId, alias),
    onSuccess: (_, alias) => {
      void queryClient.invalidateQueries({
        queryKey: aliasKeys.record(recordId),
      })
      toast.success(t('notebook.recordPage.aliases.removed', { alias }))
    },
    onError: failed,
  })

  const names = aliases.data ?? []

  if (names.length === 0) return null

  return (
    <InspectorSection
      title={t('notebook.recordPage.aliases.title')}
      action={
        canEdit ? (
          <Button
            variant="quiet"
            size="sm"
            icon="plus"
            onClick={() => setAdding(true)}
          >
            {t('common.actions.add')}
          </Button>
        ) : null
      }
    >
      <ul
        data-record-aliases
        className="m-0 flex list-none flex-wrap gap-1.5 p-0"
      >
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
      <AddAliasDialog
        recordId={recordId}
        open={adding}
        onOpenChange={setAdding}
      />
    </InspectorSection>
  )
}

/** The other names of the page's own record, in the one place they are shown. */
export function PageAliases() {
  const recordId = use(RecordAliasContext)

  return recordId ? <RecordAliases recordId={recordId} /> : null
}

export function AddAliasMenuItem({
  onOpen,
  icon,
}: {
  onOpen: () => void

  /** For a menu whose other items have icons. */
  icon?: IconName
}) {
  const canEdit = useHasCapability('record.create')

  if (!canEdit) return null

  return (
    <DropdownMenuItem icon={icon} onClick={onOpen}>
      {t('notebook.recordPage.aliases.addAnother')}
    </DropdownMenuItem>
  )
}

export function AddAliasDialog({
  recordId,
  open,
  onOpenChange,
}: {
  recordId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState('')

  const add = useMutation({
    mutationFn: (alias: string) => addRecordAlias(client, recordId, alias),
    onSuccess: (_, alias) => {
      setDraft('')
      onOpenChange(false)
      void queryClient.invalidateQueries({
        queryKey: aliasKeys.record(recordId),
      })
      toast.success(t('notebook.recordPage.aliases.added', { alias }))
    },
    onError: failed,
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={t('notebook.recordPage.aliases.dialogTitle')} />
        <DialogBody>
          <form
            id="add-alias-form"
            onSubmit={(event) => {
              event.preventDefault()

              if (draft.trim() && !add.isPending) add.mutate(draft)
            }}
          >
            <Field
              label={t('notebook.recordPage.aliases.name')}
              hint={t('notebook.recordPage.aliases.hint')}
            >
              <Input
                autoFocus
                placeholder={t('notebook.recordPage.aliases.placeholder')}
                value={draft}
                maxLength={120}
                onChange={(event) => setDraft(event.target.value)}
              />
            </Field>
          </form>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            type="submit"
            form="add-alias-form"
            variant="primary"
            disabled={!draft.trim() || add.isPending}
          >
            {t('notebook.recordPage.aliases.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
