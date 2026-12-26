import { useState } from 'react'

import { Textarea } from '#/components/ui/textarea'

/**
 * A heading typed over where it stands. It wraps like the heading it is, and
 * saves when the person leaves it or presses Enter.
 */
export function TitleField({
  label,
  value,
  placeholder,
  required = false,
  autoFocus = false,
  onSave,
}: {
  label: string
  value: string
  placeholder?: string
  /** Goes back to what it was when it is emptied. */
  required?: boolean
  autoFocus?: boolean
  onSave: (next: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <Textarea
      grow
      aria-label={label}
      placeholder={placeholder}
      autoFocus={autoFocus}
      maxLength={300}
      value={draft ?? value}
      onFocus={(event) => {
        if (autoFocus) event.currentTarget.select()
      }}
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
      className="-mx-1.5 block w-[calc(100%+12px)] border-transparent bg-transparent px-1.5 py-0 font-[inherit] text-[length:inherit] leading-[inherit] min-h-0 text-inherit hover:border-border max-md:min-h-0 max-md:py-0"
    />
  )
}
