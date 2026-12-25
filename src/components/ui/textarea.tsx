import { cn } from '#/lib/utils'
import { useFieldInvalid } from '#/lib/field-invalid'

/**
 * `grow` starts as tall as an input and gets taller as the text wraps, for a
 * field that may hold a word or a paragraph.
 */
export function Textarea({
  className,
  grow = false,
  ...props
}: React.ComponentProps<'textarea'> & { grow?: boolean }) {
  const invalid = useFieldInvalid()

  return (
    <textarea
      aria-invalid={invalid}
      className={cn(
        'w-full rounded-md border border-border bg-surface px-2 py-1.5 text-body text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-invalid:border-danger',
        grow &&
          'field-sizing-content max-h-48 min-h-[30px] resize-none py-[3px] max-md:min-h-10 max-md:py-2',
        className,
      )}
      rows={grow ? 1 : undefined}
      {...props}
    />
  )
}
