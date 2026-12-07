import { useState } from 'react'

import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { IconButton } from '#/components/ui/icon-button'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : t('common.states.failed')
}

/**
 * The "More" menu for something that can be retired and, where the database
 * allows it, brought back: measurement tables, sheet layouts, pipeline
 * versions. `onRestore` is left out where a retirement is permanent.
 */
export function LifecycleMenu({
  noun,
  retired,
  consequence,
  onRetire,
  onRestore,
}: {
  noun: string
  retired: boolean
  consequence: string
  onRetire: () => Promise<unknown>
  onRestore?: () => Promise<unknown>
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      toast(done)
    } catch (cause) {
      toast(t('common.lifecycle.couldNot', { noun }), {
        description: errorText(cause),
      })
    } finally {
      setBusy(false)
    }
  }

  if (retired && !onRestore) return null

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton
              variant="secondary"
              icon="more"
              label={t('common.actions.more')}
            />
          }
        />
        <DropdownMenuContent align="end">
          {retired ? (
            <DropdownMenuItem
              icon="archiveRestore"
              onClick={() =>
                onRestore
                  ? void run(
                      onRestore,
                      t('common.lifecycle.restored', { noun }),
                    )
                  : undefined
              }
            >
              {t('common.lifecycle.restore', { noun })}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              icon="archive"
              danger
              onClick={() => setConfirming(true)}
            >
              {t('common.lifecycle.retire', { noun })}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog open={confirming} onOpenChange={setConfirming}>
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('common.lifecycle.retireQuestion', { noun })}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>{consequence}</ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              variant="danger-fill"
              disabled={busy}
              onClick={() =>
                void run(onRetire, t('common.lifecycle.retired', { noun }))
              }
            >
              {t('common.lifecycle.retire', { noun })}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </>
  )
}
