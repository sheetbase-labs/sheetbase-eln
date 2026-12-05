import type { ComponentProps } from 'react'

import { Button } from '#/components/ui/button'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import {
  HazardPictograms,
  SignalWordBadge,
} from '#/components/materials/material-safety'
import type { MaterialListRow } from '#/components/materials/materials-data'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { t } from '#/copy'

export function LotMarks({
  signalWord,
  pictograms,
}: {
  signalWord: ComponentProps<typeof SignalWordBadge>['word'] | null | undefined
  pictograms: ComponentProps<typeof HazardPictograms>['pictograms']
}) {
  return (
    <>
      {signalWord ? <SignalWordBadge word={signalWord} /> : null}
      <HazardPictograms pictograms={pictograms} size={22} />
    </>
  )
}

export function LotStateLine({
  row,
  quarantined,
  replacement,
  holdBusy,
  onRestore,
  onRegisterReplacement,
}: {
  row: MaterialListRow
  quarantined: boolean
  replacement: { targetIdentifier: string } | null
  holdBusy: boolean
  onRestore: () => void
  onRegisterReplacement: () => void
}) {
  if (quarantined) {
    return (
      <RecordStateLine
        tone="bad"
        action={
          <Button size="sm" disabled={holdBusy} onClick={onRestore}>
            {t('common.actions.restore')}
          </Button>
        }
      >
        {t('library.materials.lot.quarantinedLine')}
      </RecordStateLine>
    )
  }

  if (row.expiryNote) {
    return (
      <RecordStateLine
        tone={row.attention?.tone === 'bad' ? 'bad' : 'warn'}
        action={
          replacement ? null : (
            <Button size="sm" onClick={onRegisterReplacement}>
              {t('library.materials.lot.registerReplacement')}
            </Button>
          )
        }
      >
        {replacement
          ? t('library.materials.lot.replacementRegistered', {
              note: row.expiryNote,
              identifier: replacement.targetIdentifier,
            })
          : t('library.materials.lot.noReplacementYet', {
              note: row.expiryNote,
            })}
      </RecordStateLine>
    )
  }

  if (row.attention) {
    return (
      <RecordStateLine
        tone="warn"
        action={
          replacement ? null : (
            <Button size="sm" onClick={onRegisterReplacement}>
              {t('library.materials.lot.registerReplacement')}
            </Button>
          )
        }
      >
        {t('library.materials.lot.lowStockLine', { stock: row.stock })}
      </RecordStateLine>
    )
  }

  return null
}

export function LotActions({
  recordId,
  usable,
  onUse,
}: {
  recordId: string
  usable: boolean
  onUse: () => void
}) {
  return (
    <>
      <FavouriteToggle kind="record" objectId={recordId} />
      <Button
        variant="primary"
        disabled={!usable}
        title={
          usable
            ? undefined
            : t('library.materials.lot.aQuarantinedExpiredOrEmpty')
        }
        onClick={onUse}
      >
        {t('library.materials.lot.use')}
      </Button>
    </>
  )
}

export function LotMoreItems({
  usable,
  quarantined,
  holdBusy,
  onRegisterReplacement,
  onMakeSolution,
  onPrintLabel,
  onRestore,
  onQuarantine,
}: {
  usable: boolean
  quarantined: boolean
  holdBusy: boolean
  onRegisterReplacement: () => void
  onMakeSolution: () => void
  onPrintLabel: () => void
  onRestore: () => void
  onQuarantine: () => void
}) {
  return (
    <>
      <DropdownMenuItem icon="plus" onClick={onRegisterReplacement}>
        {t('library.materials.lot.registerReplacementLot')}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!usable} onClick={onMakeSolution}>
        {t('library.materials.solution.useInSolution')}
      </DropdownMenuItem>
      <DropdownMenuItem icon="download" onClick={onPrintLabel}>
        {t('safety.label.print')}
      </DropdownMenuItem>
      {quarantined ? (
        <DropdownMenuItem disabled={holdBusy} onClick={onRestore}>
          {t('common.actions.restore')}
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem danger onClick={onQuarantine}>
          {t('library.materials.lot.quarantine')}
        </DropdownMenuItem>
      )}
    </>
  )
}
