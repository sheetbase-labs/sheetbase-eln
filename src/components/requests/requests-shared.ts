import { z } from 'zod'

import type { RequestRow, RequestStatus } from '#/lib/requests'
import type { Tone } from '#/components/ui/status'
import { statusTone as workflowTone, statusWord } from '#/lib/status-words'
import { isCustomStatus } from '#/lib/workflow-words'
import { t } from '#/copy'

export function statusTone(status: RequestStatus, kind?: string): Tone {
  return workflowTone(status, kind)
}

export function requestStatusWord(
  status: RequestStatus,
  kind?: string,
): string {
  if (isCustomStatus(kind, status)) return statusWord(status, kind)

  const word = REQUEST_WORDS.find((w) => w === status)

  return word ? t(`requests.statuses.${word}`) : statusWord(status, kind)
}

const REQUEST_WORDS = [
  'requested',
  'accepted',
  'declined',
  'completed',
] as const

const answerText = z.string()
const answerNumber = z.number()
const answerFlag = z.boolean()

function asText<Value>(answer: Value): string {
  const text = answerText.safeParse(answer)

  if (text.success) return text.data.trim()

  const number = answerNumber.safeParse(answer)

  if (number.success) return String(number.data)

  const flag = answerFlag.safeParse(answer)

  if (flag.success) return flag.data ? 'Yes' : 'No'

  return ''
}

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

/** The day it is needed, where the lab's form asks for one. */
export function requestNeededBy(request: RequestRow): string | undefined {
  const day = asText(request.custom_fields?.needed_by)

  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined
}

export function requestSummary(request: RequestRow): string {
  return Object.entries(request.custom_fields ?? {})
    .flatMap(([key, value]) => (key === 'needed_by' ? [] : [asText(value)]))
    .filter((value) => value !== '')
    .slice(0, 3)
    .join(' · ')
}

export function requestText(request: RequestRow, asker: string): string {
  return [request.identifier, request.title, asker, requestSummary(request)]
    .join(' ')
    .toLowerCase()
}
