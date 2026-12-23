import { t } from '#/copy'
import { InspectorHeader as PanelHeader } from '#/components/ui/layout'

/** The record notebook's side panel header, on the shared panel header. */
export function InspectorHeader({
  recordType,
  title,
  status,
  onClose,
}: {
  recordType?: string
  title: string
  status?: React.ReactNode
  onClose?: () => void
}) {
  return (
    <PanelHeader
      title={title}
      status={
        recordType || status ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-fg-muted">
            {recordType ? <span>{recordType}</span> : null}
            {status}
          </span>
        ) : undefined
      }
      onClose={onClose}
      closeLabel={t('notebook.inspector.closeInspectorAriaLabel')}
    />
  )
}
