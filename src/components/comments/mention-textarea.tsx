import { t } from '#/copy'
import * as React from 'react'
import { createPortal } from 'react-dom'

import { activeMention, insertMention, matchMentions } from '#/lib/mentions'
import type { MentionCandidate } from '#/lib/mentions'
import { Person } from '#/components/ui/person'
import { cn } from '#/lib/utils'
import { useAnchoredPlacement } from '#/lib/use-anchored-placement'
import { Card } from '#/components/ui/card'

export function MentionTextarea({
  value,
  onChange,
  candidates,
  className,
  ...props
}: {
  value: string
  onChange: (value: string) => void
  candidates: readonly MentionCandidate[]
  className?: string
} & Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'onChange'
>) {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = React.useState(0)
  const [index, setIndex] = React.useState(0)
  const [dismissed, setDismissed] = React.useState(false)
  const pendingCaret = React.useRef<number | null>(null)
  const listId = React.useId()

  const active = activeMention(value, caret)

  const options =
    active && !dismissed ? matchMentions(active.query, candidates) : []

  const open = options.length > 0

  function choose(candidate: MentionCandidate) {
    const next = insertMention(value, caret, candidate.name)

    if (!next) return
    onChange(next.text)
    setCaret(next.caret)
    setIndex(0)
    pendingCaret.current = next.caret
  }

  const listRef = React.useRef<HTMLUListElement>(null)

  const placement = useAnchoredPlacement({
    open,
    ref: listRef,
    maxHeight: 192,
    getAnchor: () => {
      const box = ref.current?.getBoundingClientRect()

      return box ? { top: box.top, bottom: box.bottom, left: box.left } : null
    },
  })

  React.useLayoutEffect(() => {
    if (pendingCaret.current === null) return
    const textarea = ref.current

    if (!textarea || textarea.value !== value) return
    textarea.focus()
    textarea.setSelectionRange(pendingCaret.current, pendingCaret.current)
    pendingCaret.current = null
  }, [value])

  return (
    <div className="relative">
      <textarea
        ref={ref}
        {...props}
        className={className}
        value={value}
        {...(candidates.length > 0
          ? {
              role: 'combobox',
              'aria-expanded': open,
              'aria-autocomplete': 'list' as const,
              'aria-controls': open ? listId : undefined,
            }
          : {})}
        onChange={(event) => {
          onChange(event.target.value)
          setCaret(event.target.selectionStart)
          setIndex(0)
          setDismissed(false)
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={(event) => {
          if (!open) return

          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setIndex((current) => (current + 1) % options.length)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setIndex(
              (current) => (current - 1 + options.length) % options.length,
            )
          } else if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault()
            choose(options[index] ?? options[0])
          } else if (event.key === 'Escape') {
            event.preventDefault()
            setDismissed(true)
          }
        }}
      />
      {open && typeof document !== 'undefined'
        ? createPortal(
            <Card
              render={<ul ref={listRef} />}
              tone="plain"
              padding="none"
              id={listId}
              role="listbox"
              aria-label={t('notebook.mentionTextarea.ariaLabel')}
              className={cn(
                'z-[100] w-64 max-w-[calc(100vw-16px)] animate-dialog-in overflow-auto overscroll-contain bg-popover p-1 shadow-overlay',
              )}
              style={placement.style}
            >
              {options.map((candidate, position) => (
                <li
                  key={candidate.userId}
                  role="option"
                  aria-selected={position === index}
                  className={cn(
                    'cursor-pointer rounded px-2 py-1 text-caption',
                    position === index && 'bg-surface-muted',
                  )}

                  onMouseDown={(event) => {
                    event.preventDefault()
                    choose(candidate)
                  }}
                >
                  <Person userId={candidate.userId} name={candidate.name} />
                </li>
              ))}
            </Card>,
            document.body,
          )
        : null}
    </div>
  )
}
