import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { usePlatform } from '#/lib/use-platform'
import { formatShortcut } from '#/lib/shortcuts'
import { Tooltip } from '#/components/ui/tooltip'
import { openAssistant } from '#/lib/assistant-context'
import { usePageAi } from '#/lib/use-page-ai'

export function AssistantTrigger({ className }: { className?: string }) {
  const platform = usePlatform()
  const { available } = usePageAi()

  if (!available) return null

  return (
    <Tooltip
      content={t('notebook.askAiButton.withShortcut', {
        shortcut: formatShortcut('mod+j', platform),
      })}
    >
      <Button
        variant="quiet"
        size="icon"
        icon="spark"
        aria-label={t('notebook.askAiButton.ariaLabel')}
        aria-keyshortcuts="Meta+J Control+J"
        data-testid="assistant-trigger"
        className={className}
        onClick={() => openAssistant()}
      />
    </Tooltip>
  )
}
