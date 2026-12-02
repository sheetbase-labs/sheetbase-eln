import { z } from 'zod'

import type { RequestRow, RequestStatus } from '#/lib/requests'
import type { Tone } from '#/components/ui/status'
import { statusTone as workflowTone, statusWord } from '#/lib/status-words'
import { isCustomStatus } from '#/lib/workflow-words'
import { t } from '#/copy'

export function statusTone(status: RequestStatus, kind?: string): Tone {
  if (isCustomStatus(kind, status)) return workflowTone(status, kind)

  switch (status) {
    case 'requested':
      return 'warn'
    case 'accepted':
      return 'progress'
    case 'completed':
      return 'ok'
    default:
      return 'none'
  }
}

/** A request's status in words: the lab's own, or the request wording. */
export function requestStatusWord(status: RequestStatus, kind?: string): string {
  if (isCustomStatus(kind, status)) return statusWord(status, kind)

  return Object.hasOwn(REQUEST_WORDS, status)
    ? t(`requests.statuses.${status as 'requested'}`)
    : statusWord(status, kind)
}

const REQUEST_WORDS = {
  requested: true,
  accepted: true,
  declined: true,
  completed: true,
}

/** The three answer shapes a request form collects, each with a text form. */
const answerText = z.string()
const answerNumber = z.number()
const answerFlag = z.boolean()

/** An answer as one line of text, or nothing when it has no text form. */
function asText<Value>(answer: Value): string {
  const text = answerText.safeParse(answer)

  if (text.success) return text.data.trim()

  const number = answerNumber.safeParse(answer)

  if (number.success) return String(number.data)

  const flag = answerFlag.safeParse(answer)

  if (flag.success) return flag.data ? 'Yes' : 'No'

  return ''
}

/** The answers the form collected, labelled, in the order they were set. */
export function requestDetails(
  request: RequestRow,
  fieldLabels: Map<string, string>,
): Array<[string, string]> {
  return Object.entries(request.custom_fields ?? {})
    .map(([key, value]): [string, string] => [
      fieldLabels.get(key) ?? key,
      asText(value),
    ])
    .filter(([, value]) => value !== '')
}

/** The one line a list shows beside a title: the first few answers. */
export function requestSummary(request: RequestRow): string {
  return Object.values(request.custom_fields ?? {})
    .map(asText)
    .filter((value) => value !== '')
    .slice(0, 3)
    .join(' · ')
}

export function requestText(request: RequestRow, asker: string): string {
  return [request.identifier, request.title, asker, requestSummary(request)]
    .join(' ')
    .toLowerCase()
}
