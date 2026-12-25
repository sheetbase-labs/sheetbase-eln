import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useWorkspaceMemberNames } from '#/components/projects/project-data'
import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Muted, Section } from '#/components/ui/layout'
import { linkifyIdentifiers } from '#/components/ui/linked-ids'
import { toast } from '#/components/ui/sonner'
import { Textarea } from '#/components/ui/textarea'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import { invalidateRecordChange } from '#/lib/query-invalidation'
import {
  fetchHandledForms,
  isOpenRequest,
  nextDecisions,
  requestKeys,
} from '#/lib/requests'
import type { RequestDecision, RequestForm, RequestRow } from '#/lib/requests'

import { useDecideRequest } from './request-instant'
import { requestStatusWord } from './requests-shared'

/** What the lab answered, and the place to answer for whoever handles it. */
export function RequestReply({
  request,
  form,
  userId,
  locked,
}: {
  request: RequestRow
  form: RequestForm
  userId: string
  locked: boolean
}) {
  const names = useWorkspaceMemberNames().data

  const handled = useQuery({
    queryKey: requestKeys.handled,
    queryFn: () => fetchHandledForms(notebookDataClient),
    staleTime: 30_000,
  })

  const canReply =
    !locked &&
    Boolean(handled.data?.includes(request.kind)) &&
    nextDecisions(request.status, request.kind).length > 0

  return (
    <Section title={t('requests.reply.title')}>
      {request.decided_at || !canReply ? (
        <RequestAnswer request={request} form={form} names={names} />
      ) : null}
      {canReply ? (
        <ReplyForm
          request={request}
          userId={userId}
          askerName={names?.get(request.created_by_user_id) ?? ''}
        />
      ) : null}
    </Section>
  )
}

function RequestAnswer({
  request,
  form,
  names,
}: {
  request: RequestRow
  form: RequestForm
  names: ReadonlyMap<string, string> | undefined
}) {
  if (!request.decided_at)
    return isOpenRequest(request.status, request.kind) ? (
      <Muted>{waitingFor(form, names)}</Muted>
    ) : (
      <Muted>{t('requests.reply.none')}</Muted>
    )

  const by = names?.get(request.decided_by ?? '')
  const status = requestStatusWord(request.status, request.kind)
  const date = formatDate(request.decided_at)

  return (
    <div className="flex flex-col gap-1" data-testid="request-answer">
      {request.decision_note ? (
        <p className="m-0 whitespace-pre-line text-body text-fg">
          {linkifyIdentifiers(request.decision_note)}
        </p>
      ) : null}
      <Muted>
        {by
          ? t('requests.reply.decidedBy', { status, name: by, date })
          : t('requests.reply.decided', { status, date })}
      </Muted>
    </div>
  )
}

const anyOf = new Intl.ListFormat('en-GB', { type: 'disjunction' })

function waitingFor(
  form: RequestForm,
  names: ReadonlyMap<string, string> | undefined,
): string {
  const handlers = form.handler_user_ids.flatMap((id) => names?.get(id) ?? [])

  return handlers.length > 0
    ? t('requests.reply.waitingFor', { names: anyOf.format(handlers) })
    : t('requests.reply.waiting')
}

function ReplyForm({
  request,
  userId,
  askerName,
}: {
  request: RequestRow
  userId: string
  askerName: string
}) {
  const queryClient = useQueryClient()
  const [note, setNote] = useState('')

  // A decision shows at once and saves behind. If the server refuses, the
  // request goes back and the note is put back in its box.
  const decide = useDecideRequest({
    onSaved: (input) => {
      toast.success(
        t('requests.decide.saved', {
          status: t(`requests.statuses.${input.decision}`).toLowerCase(),
        }),
      )
      void invalidateRecordChange(queryClient, {
        recordId: request.id,
        kind: request.kind,
      })
    },
    onFailed: (_error, input) => setNote(input.note),
  })

  const run = (decision: RequestDecision) => {
    setNote('')
    void decide.run({ id: request.id, decision, note, by: userId })
  }

  return (
    <div className="flex flex-col gap-3">
      <Field
        label={t('requests.decide.note', { name: askerName })}
        hint={t('requests.decide.noteHint')}
      >
        <Textarea
          rows={3}
          maxLength={4000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        {nextDecisions(request.status, request.kind).map((decision, index) => (
          <Button
            key={decision}
            variant={index === 0 ? 'primary' : 'secondary'}
            onClick={() => run(decision)}
          >
            {t(`requests.decisions.${decision}`)}
          </Button>
        ))}
      </div>
    </div>
  )
}
