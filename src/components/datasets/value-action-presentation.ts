import { z } from 'zod'

import { t } from '#/copy'
import type { DatasetSystemFlagProvenance } from '#/lib/dataset-flags'
import { formatDate, formatNotebookDateTime } from '#/lib/notebook-data'
import { displayTimeOrDuration } from '#/lib/time-duration'
import { personName } from '#/lib/well-person'
import type { MarkOutOfRangeDialogProps } from './value-actions'

interface RuleThresholdMembers {
  min?: number | string
  max?: number | string
  cvPercent?: number | string
  replicateCount?: number | string
  maxCvPercent?: number | string
}

const missingValueSchema = z.union([z.null(), z.undefined()])

function isRuleThresholdMembers(
  value: DatasetSystemFlagProvenance['threshold'],
): value is RuleThresholdMembers {
  return value instanceof Object && !(value instanceof Function)
}

export function formatProvenanceValue(
  value: DatasetSystemFlagProvenance['evaluatedValue'],
): string {
  if (missingValueSchema.safeParse(value).success)
    return t('data.valueActions.noValue')

  if (value instanceof Object && !(value instanceof Function))
    return JSON.stringify(value)

  return String(value)
}

export function formatSelectedValue(
  value: MarkOutOfRangeDialogProps['value'],
): string {
  if (missingValueSchema.safeParse(value).success) return '—'

  return String(value)
}

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'

export function formatNumberByWorkspace(
  value: number,
  format: 'decimal' | 'scientific',
): string {
  if (!Number.isFinite(value)) return String(value)

  const magnitude = Math.abs(value)

  if (format === 'scientific' && magnitude !== 0) {
    if (magnitude < 1000 && magnitude >= 0.001) return String(value)

    const [mantissa = '', exponent = '0'] = value
      .toExponential(2)
      .replace(/\.?0+e/, 'e')
      .split('e')

    const power = Number(exponent)

    const digits = String(Math.abs(power))
      .split('')
      .map((digit) => SUPERSCRIPT.charAt(Number(digit)))
      .join('')

    return `${mantissa}×10${power < 0 ? '⁻' : ''}${digits}`
  }

  return value.toLocaleString('en-GB', { maximumFractionDigits: 12 })
}

export function formatDatasetValue(
  logicalType: string,
  value: MarkOutOfRangeDialogProps['value'],
  people?: ReadonlyMap<string, string>,
  numberFormat?: 'decimal' | 'scientific',
): string {
  const number = z.number().safeParse(value)

  if (
    numberFormat &&
    number.success &&
    (logicalType === 'integer' || logicalType === 'decimal')
  )
    return formatNumberByWorkspace(number.data, numberFormat)

  if (value != null && (logicalType === 'time' || logicalType === 'duration'))
    return displayTimeOrDuration(logicalType, value)

  const instant = z.string().safeParse(value)

  if (
    instant.success &&
    (logicalType === 'timestamp' || logicalType === 'date') &&
    !Number.isNaN(Date.parse(instant.data))
  )
    return logicalType === 'date'
      ? formatDate(instant.data)
      : formatNotebookDateTime(instant.data)

  const person = z.string().safeParse(value)

  if (logicalType === 'person' && person.success)
    return personName(person.data, people)

  return formatSelectedValue(value)
}

export function formatRuleThreshold(
  rule: DatasetSystemFlagProvenance['rule'],
  threshold: DatasetSystemFlagProvenance['threshold'],
): string | null {
  if (!isRuleThresholdMembers(threshold)) return null

  const th = threshold

  if (rule === 'out_of_range') {
    const { min, max } = th

    if (min != null && max != null) return `expected ${min}–${max}`

    if (max != null) return `expected at most ${max}`

    if (min != null) return `expected at least ${min}`

    return null
  }

  if (rule === 'missing_unit') return t('data.valueActions.fieldRequiresUnit')
  const parts: string[] = []

  if (th.cvPercent != null) parts.push(`CV ${th.cvPercent}%`)

  if (th.replicateCount != null) parts.push(`${th.replicateCount} replicates`)

  if (th.maxCvPercent != null) parts.push(`limit ${th.maxCvPercent}%`)

  return parts.length ? parts.join(' · ') : null
}
