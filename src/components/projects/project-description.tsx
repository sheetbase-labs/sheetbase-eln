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

import { PROJECTS_KEY, setProjectDescription } from './project-data'
import type { ProjectSummary } from './project-data'

/** How long the text must rest before it is saved without the person leaving it. */
const REST_MS = 1500

/**
 * What the project is for, at the top of its Overview, written in the same
 * editor as a notebook entry: click in and type, with headings, lists, bold,
 * links and record IDs. It is always editable, so there is nothing to press:
 * the text saves as it rests and when the person leaves it, and a toast
 * offers Undo. People who cannot manage the project read it, and a project
 * with nothing written shows them nothing.
 */
export function ProjectDescription({
  project,
  canEdit,
}: {
  project: Pick<ProjectSummary, 'id' | 'description' | 'archivedAt'>
  canEdit: boolean
}) {
  const queryClient = useQueryClient()
  const saved = project.description ?? ''
  const editable = canEdit && !project.archivedAt

  const [payload, setPayload] = useState<RichTextPayload>(() => ({
    doc: markdownToRichText(saved),
  }))

  // What was last written, and what it was when the person started typing.
  const written = useRef(saved)
  const baseline = useRef(saved)
  // The text the editor itself last made, so a saved copy that matches it
  // never resets the caret.
  const typed = useRef(saved)
  const focused = useRef(false)
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const write = useMutation({
    mutationFn: async ({ next }: { next: string; previous: string }) => {
      await setProjectDescription(project.id, next)
    },
    onMutate: ({ next }) => {
      written.current = next
      setShown(queryClient, project.id, next)
    },
    onError: (error, { previous }) => {
      written.current = previous
      setShown(queryClient, project.id, previous)
      toast.error(
        error instanceof Error
          ? error.message
          : t('projects.description.failed'),
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
    },
  })

  // A change that did not come from this editor (Undo, another tab, the
  // assistant) replaces the text, unless the person is in the middle of typing.
  useEffect(() => {
    if (focused.current || saved === typed.current) return
    typed.current = saved
    written.current = saved
    baseline.current = saved
    setPayload({ doc: markdownToRichText(saved) })
  }, [saved])

  useEffect(() => () => clearTimeout(rest.current), [])

  const current = useMemo(() => richTextToMarkdown(payload.doc), [payload])

  const save = (value: string) => {
    if (value === written.current) return
    write.mutate({ next: value, previous: written.current })
  }

  if (!editable) {
    return saved ? (
      <div
        data-testid="project-description"
        className="max-w-[80ch] min-w-0 text-body"
      >
        <RichTextContent payload={{ doc: markdownToRichText(saved) }} />
      </div>
    ) : null
  }

  return (
    <div
      data-testid="project-description"
      className="max-w-[80ch] min-w-0 text-body"
      onFocus={() => {
        if (focused.current) return
        focused.current = true
        baseline.current = written.current
      }}
    >
      <RichTextEditor
        payload={payload}
        placeholder={t('projects.description.placeholder')}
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

            toast(t('projects.description.saved'), {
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

/** Puts a description into the cached project list, so the page shows it before the write is read back. */
function setShown(
  queryClient: ReturnType<typeof useQueryClient>,
  projectId: string,
  description: string,
) {
  queryClient.setQueryData<ProjectSummary[]>(
    [...PROJECTS_KEY, 'summary'],
    (rows) =>
      rows?.map((row) =>
        row.id === projectId
          ? { ...row, description: description || null }
          : row,
      ),
  )
}
