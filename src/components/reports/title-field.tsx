import { useState } from 'react'

import { Textarea } from '#/components/ui/textarea'
import { cn } from '#/lib/utils'

/**
 * One line of text that wraps, and saves when the person leaves it or presses
 * Enter.
 */
export function TitleField({
  label,
  value,
  placeholder,
  required = false,
  className,
  onSave,
}: {
  label: string
  value: string
  placeholder?: string
  /** Goes back to what it was when it is emptied. */
  required?: boolean
  className?: string
  onSave: (next: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <Textarea
      grow
      aria-label={label}
      placeholder={placeholder}
      maxLength={300}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value.replaceAll('\n', ' '))}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.currentTarget.blur()
        }

        if (event.key === 'Escape') setDraft(null)
      }}
      onBlur={() => {
        const next = draft?.trim()

        setDraft(null)

        if (next === undefined || next === value || (required && !next)) return
        onSave(next)
      }}
      className={cn(
        'min-h-0 resize-none py-0 max-md:min-h-0 max-md:py-0',
        className,
      )}
    />
  )
}
