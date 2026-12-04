import { Notice } from '#/components/ui/alert'
import { t } from '#/copy'

export function NotFoundNotice({
  what,
  action,
}: {
  what: string

  action?: React.ReactNode
}) {
  return (
    <Notice
      tone="info"
      icon="info"
      title={t('settings.uiKit.notFoundNotice.found', { what })}
      action={action}
    >
      {t('settings.uiKit.notFoundNotice.linkMayWrong', { what })}
    </Notice>
  )
}
