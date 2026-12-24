import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import { SharedListSelect } from '#/components/models/shared-list-select'
import { t } from '#/copy'
import type { FieldOption } from '#/lib/field-definition'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import type {
  SheetDefinition,
  SheetDefinitionVersion,
} from '#/lib/sheet-definition-data'
import { setSheetColumnList } from '#/lib/sheet-definition-add-column'
import { addColumnToTemplateSheet } from '#/lib/template-sheet-column'
import { leftBehind } from '#/lib/term-lists'
import type { SharedTermList } from '#/lib/term-lists'

/**
 * Pick or change the shared list of a choice column that already exists, in a
 * draft template. Choices the column had that the list lacks stay as retired
 * ones, so nothing stored against them is lost.
 */
export function ChangeColumnListDialog({
  open,
  onOpenChange,
  templateVersion,
  placementId,
  sectionName,
  sheet,
  definition,
  columnId,
  columnLabel,
  listId,
  options,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  templateVersion: NotebookTemplateVersion
  placementId: string
  sectionName: string
  sheet: SheetDefinitionVersion
  definition: SheetDefinition
  columnId: string
  columnLabel: string
  listId: string | null
  options: readonly FieldOption[]
}) {
  const queryClient = useQueryClient()
  const [picked, setPicked] = useState<SharedTermList | null | undefined>()
  const changed = picked !== undefined && (picked?.id ?? null) !== listId
  const behind = leftBehind({ options }, picked ?? null)

  const save = useMutation({
    mutationFn: () =>
      addColumnToTemplateSheet(
        {
          definitionId: definition.id,
          definitionRevision: definition.revision,
          templateVersionId: templateVersion.id,
          templateRevision: templateVersion.revision,
          placementId,
        },
        setSheetColumnList(sheet.configuration, columnId, picked ?? null),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'templates'],
      })
      toast(
        t('library.templates.changeColumnList.saved', {
          name: columnLabel,
          section: sectionName,
        }),
      )
      onOpenChange(false)
      setPicked(undefined)
      save.reset()
    },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)

        if (!next) {
          setPicked(undefined)
          save.reset()
        }
      }}
    >
      <DialogContent>
        <DialogHeader
          title={t('library.templates.changeColumnList.title', {
            column: columnLabel,
          })}
          description={t('library.templates.changeColumnList.description')}
        />
        <DialogBody>
          <SharedListSelect
            listId={picked === undefined ? listId : (picked?.id ?? null)}
            options={options}
            onPick={setPicked}
          />
          {behind > 0 ? (
            <Notice tone="warn">
              {t('library.templates.changeColumnList.behind', {
                count: behind,
              })}
            </Notice>
          ) : null}
          {save.error ? (
            <Notice tone="bad">
              {save.error.message ||
                t('library.templates.changeColumnList.failed')}
            </Notice>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            type="button"
            variant="primary"
            disabled={!changed || save.isPending}
            onClick={() => save.mutate()}
          >
            {t('library.templates.changeColumnList.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
