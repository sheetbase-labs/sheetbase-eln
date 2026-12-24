import { useState } from 'react'
import { Link } from '@tanstack/react-router'

import { useRecordModelFields } from '#/components/models/models-data'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { nextDecisions } from '#/lib/requests'
import type { RequestDecision, RequestRow } from '#/lib/requests'

import { requestDetails } from './requests-shared'
import { DescriptionList } from '#/components/ui/layout'

export function DecideRequestDialog(props: DecideRequestDialogProps) {
  return <RequestDecision key={props.request?.id ?? ''} {...props} />
}

interface DecideRequestDialogProps {
  request: RequestRow | null
  askerName: string
  onClose: () => void
  onDecide: (
    request: RequestRow,
    decision: RequestDecision,
    note: string,
  ) => void

  /** What was typed when the server refused the last decision. */
  typedNote?: string
}

function RequestDecision({
  request,
  askerName,
  onClose,
  onDecide,
  typedNote = '',
}: DecideRequestDialogProps) {
  const fields = useRecordModelFields(request?.kind ?? '')

  const fieldLabels = new Map(
    (fields.data ?? []).map((f) => [f.fieldName, f.label] as const),
  )

  const [note, setNote] = useState(typedNote)

  const details = request ? requestDetails(request, fieldLabels) : []

  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('requests.decide.title', {
            identifier: request?.identifier ?? '',
          })}
        />
        <DialogBody>
          {request ? (
            <div className="flex flex-col gap-3">
              <div>
                <p className="m-0 font-medium">{request.title}</p>
                <p className="m-0 text-label text-fg-muted">
                  {t('requests.decide.askedBy', {
                    name: askerName,
                    date: formatDate(request.created_at),
                  })}
                </p>
              </div>
              {details.length > 0 ? (
                <DescriptionList
                  labelWidth={120}
                  className="text-body"
                  items={details}
                />
              ) : null}
              {request.note ? (
                <p className="m-0 text-body">
                  <span className="text-fg-muted">
                    {t('requests.decide.theirNote')}:{' '}
                  </span>
                  {request.note}
                </p>
              ) : null}
              <Field
                label={t('requests.decide.note', { name: askerName })}
                hint={t('requests.decide.noteHint')}
              >
                <Input
                  value={note}
                  maxLength={4000}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          {request ? (
            <Button
              variant="quiet"
              nativeButton={false}
              render={
                <Link
                  to="/records/$recordId"
                  params={{ recordId: request.id }}
                />
              }
            >
              {t('requests.decide.open')}
            </Button>
          ) : null}
          <span className="flex-1" />
          <DialogClose render={<Button variant="quiet" />}>
            {t('requests.decide.close')}
          </DialogClose>
          {request
            ? nextDecisions(request.status, request.kind).map((decision) => (
                <Button
                  key={decision}
                  variant={decision === 'accepted' ? 'primary' : 'secondary'}
                  onClick={() => onDecide(request, decision, note)}
                >
                  {t(`requests.decisions.${decision}`)}
                </Button>
              ))
            : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
