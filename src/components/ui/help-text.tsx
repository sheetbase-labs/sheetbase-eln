import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Icon } from '#/components/icons'
import { t } from '#/copy'
import { splitHelp } from '#/lib/help-text'

/**
 * Helper text kept to one short line. Longer copy shows its first sentence and
 * puts the rest behind an info button that opens on hover, focus or tap.
 * Non-string content renders unchanged.
 */
export function HelpText({ children }: { children: React.ReactNode }) {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- React children are either copy text or markup
  if (typeof children !== 'string') return <>{children}</>

  const { short, more } = splitHelp(children)

  if (!more) return <>{short}</>

  return (
    <>
      {short}
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={150}
          aria-label={t('common.helpText.more')}
          className="ml-1 inline-flex translate-y-[2px] items-center text-fg-faint hover:text-fg-muted focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Icon name="info" size={14} />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="max-w-[320px] px-3 py-2 text-label text-fg"
        >
          {more}
        </PopoverContent>
      </Popover>
    </>
  )
}
