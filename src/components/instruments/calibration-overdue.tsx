import { Notice } from '#/components/ui/alert'
import type { InstrumentGateMode } from '#/lib/workspace-admin'
import { t } from '#/copy'

export function CalibrationOverdueNotice({
  instrumentName,
  gateMode = 'warn',
  action,
}: {
  instrumentName: string

  gateMode?: InstrumentGateMode

  action?: React.ReactNode
}) {
  return (
    <Notice
      tone="bad"
      title={t('library.instruments.calibrationOverdue.calibrationOverdue')}
      action={action}
    >
      {gateMode === 'block'
        ? t('library.instruments.calibrationOverdue.dataRefused', {
            instrumentName,
          })
        : gateMode === 'warn'
          ? t('library.instruments.calibrationOverdue.dataFlagged', {
              instrumentName,
            })
          : t('library.instruments.calibrationOverdue.notBookable', {
              instrumentName,
            })}
      {action
        ? ''
        : t('library.instruments.calibrationOverdue.askAWorkspaceMemberWith')}
    </Notice>
  )
}
