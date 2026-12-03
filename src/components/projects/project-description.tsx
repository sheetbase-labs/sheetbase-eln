import { Children, isValidElement, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { MessageResponse } from '#/components/assist/chat/message'
import { AssistantLink } from '#/components/assist/chat/assistant-link'
import { Button } from '#/components/ui/button'
import { LinkedText } from '#/components/ui/linked-text'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

import { PROJECTS_KEY, setProjectDescription } from './project-data'
import type { ProjectSummary } from './project-data'

/** Text inside the Markdown: a record ID written there becomes a link with peek. */
function linked(children: ComponentProps<'p'>['children']) {
  return Children.map(children, (child, index) => {
    if (isValidElement(child)) return child

    // SAFETY: Markdown's `p` and `li` hold elements, strings and numbers; once an element is ruled out, a string or number is what is left.
    const text = String(child as string | number)

    return (
      // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- Markdown hands over its children in order; the same text can repeat, so the offset is the only identity.
      <LinkedText key={`${index}-${text}`} text={text} />
    )
  })
}

const COMPONENTS = {
  a: AssistantLink,
  p: ({ children }: ComponentProps<'p'>) => <p>{linked(children)}</p>,
  li: ({ children }: ComponentProps<'li'>) => <li>{linked(children)}</li>,
}

/**
 * What the project is for, at the top of its Overview. It reads as written
 * (light Markdown, record IDs as links) and is edited where it stands: there
 * is no Save button, the text saves when the person leaves it and a toast
 * offers Undo. People who cannot manage the project only read it, and a
 * project with no description shows nothing to them.
 */
export function ProjectDescription({
  project,
  canEdit,
}: {
  project: Pick<ProjectSummary, 'id' | 'description' | 'archivedAt'>
  canEdit: boolean
}) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const finished = useRef(false)
  const saved = project.description ?? ''
  const editable = canEdit && !project.archivedAt

  /** Show the text at once, then write it; put the screen back if the write fails. */
  const write = useMutation({
    mutationFn: async ({ next }: { next: string; previous: string }) => {
      await setProjectDescription(project.id, next)
    },
    onMutate: ({ next }) => setShown(queryClient, project.id, next),
    onError: (error, { previous }) => {
      setShown(queryClient, project.id, previous)
      toast.error(
        error instanceof Error
          ? error.message
          : t('projects.description.failed'),
      )
    },
    onSuccess: (_done, { next, previous }) => {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
      toast(t('projects.description.saved'), {
        action: {
          label: t('common.actions.undo'),
          onClick: () => write.mutate({ next: previous, previous: next }),
        },
      })
    },
  })

  const start = () => {
    finished.current = false
    setDraft(saved)
    setEditing(true)
  }

  const finish = (keep: boolean) => {
    if (finished.current) return
    finished.current = true
    setEditing(false)

    if (keep && draft.trim() !== saved.trim())
      write.mutate({ next: draft.trim(), previous: saved })
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-2">
        <textarea
          // react-doctor-disable-next-line react-doctor/no-autofocus -- The person pressed Add or Edit a moment ago, so the field they asked for takes the cursor.
          autoFocus
          aria-label={t('projects.description.label')}
          value={draft}
          rows={Math.min(14, Math.max(4, draft.split('\n').length + 1))}
          maxLength={20000}
          placeholder={t('projects.description.placeholder')}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') finish(false)

            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey))
              finish(true)
          }}
          className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-body leading-6 text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        />
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            // Press without taking the focus first, so leaving the field and
            // pressing Done are one save, not two.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => finish(true)}
          >
            {t('common.actions.done')}
          </Button>
          <span className="text-label text-fg-muted">
            {t('projects.description.hint')}
          </span>
        </div>
      </div>
    )
  }

  if (!saved) {
    if (!editable) return null

    return (
      <button
        type="button"
        onClick={start}
        className="w-full rounded-md border border-dashed border-border px-3 py-3 text-left text-body text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        {t('projects.description.add')}
      </button>
    )
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div
        data-testid="project-description"
        className="max-w-[80ch] min-w-0 text-body"
      >
        <MessageResponse components={COMPONENTS}>{saved}</MessageResponse>
      </div>
      {editable ? (
        <Button variant="quiet" size="sm" className="-ml-2.5" onClick={start}>
          {t('projects.description.edit')}
        </Button>
      ) : null}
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
