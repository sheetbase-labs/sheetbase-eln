import { Children } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Icon } from '#/components/icons'
import { t } from '#/copy'
import { splitHelp } from '#/lib/help-text'

// Strings and numbers are primitives; elements, arrays and promises are objects.
function isText(item: unknown): item is string | number {
  return Object(item) !== item
}

/** The info button on its own, for a value whose rule only some people need. */
export function HelpHint({ children }: { children: React.ReactNode }) {
  return (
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
        aria-label={t('common.helpText.more')}
        className="max-w-[320px] px-3 py-2 text-label text-fg"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

/**
 * Helper text kept to one short line. Longer copy shows its first sentence and
 * puts the rest behind an info button that opens on hover, focus or tap.
 * Non-string content renders unchanged.
 */
export function HelpText({ children }: { children: React.ReactNode }) {
  const items = Children.toArray(children)

  if (items.length !== 1 || !items.every(isText)) {
    return <>{children}</>
  }

  const { short, more } = splitHelp(items.join(''))

  if (!more) return <>{short}</>

  return (
    <>
      {short}
      <HelpHint>{more}</HelpHint>
    </>
  )
}
