import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { RichTextEditor } from '#/components/notebook/rich-text-editor'
import { toast } from '#/components/ui/sonner'
import { RichTextContent } from '#/lib/blocks/rich-text'
import type { RichTextPayload } from '#/lib/blocks/rich-text-data'
import {
  markdownToRichText,
  richTextToMarkdown,
} from '#/lib/blocks/rich-text-markdown'
import { t } from '#/copy'

const REST_MS = 1500

/**
 * The one description every record page uses: Markdown, edited in place,
 * saved as you go with an Undo toast. Callers say how to write it.
 */
export function RecordDescription({
  value,
  editable,
  save: persist,
  onShown,
  invalidates = [],
  placeholder = t('common.description.placeholder'),
  savedMessage = t('common.description.saved'),
}: {
  value: string | null
  editable: boolean
  save: (next: string) => Promise<void>
  onShown?: (next: string) => void
  invalidates?: readonly (readonly unknown[])[]
  placeholder?: string
  savedMessage?: string
}) {
  const queryClient = useQueryClient()
  const saved = value ?? ''

  const [payload, setPayload] = useState<RichTextPayload>(() => ({
    doc: markdownToRichText(saved),
  }))

  const written = useRef(saved)
  const baseline = useRef(saved)

  const typed = useRef(saved)
  const focused = useRef(false)
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const write = useMutation({
    mutationFn: async ({ next }: { next: string; previous: string }) => {
      await persist(next)
    },
    onMutate: ({ next }) => {
      written.current = next
      onShown?.(next)
    },
    onError: (error, { previous }) => {
      written.current = previous
      onShown?.(previous)
      toast.error(
        error instanceof Error ? error.message : t('common.description.failed'),
      )
    },
    onSuccess: () => {
      for (const queryKey of invalidates)
        void queryClient.invalidateQueries({ queryKey })
    },
  })

  useEffect(() => {
    if (focused.current || saved === typed.current) return
    typed.current = saved
    written.current = saved
    baseline.current = saved
    setPayload({ doc: markdownToRichText(saved) })
  }, [saved])

  useEffect(() => () => clearTimeout(rest.current), [])

  const current = useMemo(() => richTextToMarkdown(payload.doc), [payload])

  const save = (text: string) => {
    if (text === written.current) return
    write.mutate({ next: text, previous: written.current })
  }

  if (!editable) {
    return saved ? (
      <div data-testid="record-description" className="min-w-0 text-body">
        <RichTextContent payload={{ doc: markdownToRichText(saved) }} />
      </div>
    ) : null
  }

  return (
    <div
      data-testid="record-description"
      className="min-w-0 text-body"
      onFocus={() => {
        if (focused.current) return
        focused.current = true
        baseline.current = written.current
      }}
    >
      <RichTextEditor
        payload={payload}
        placeholder={placeholder}
        onChange={(next) => {
          setPayload(next)
          typed.current = richTextToMarkdown(next.doc)
          clearTimeout(rest.current)
          rest.current = setTimeout(
            () => save(richTextToMarkdown(next.doc)),
            REST_MS,
          )
        }}
        onBlur={() => {
          clearTimeout(rest.current)
          focused.current = false
          save(current)

          if (written.current !== baseline.current) {
            const before = baseline.current

            toast(savedMessage, {
              action: {
                label: t('common.actions.undo'),
                onClick: () =>
                  write.mutate({ next: before, previous: written.current }),
              },
            })
            baseline.current = written.current
          }
        }}
      />
    </div>
  )
}
