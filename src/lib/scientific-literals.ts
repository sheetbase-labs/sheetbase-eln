import { parseWellPosition, wellFromText } from './well-person'
import { z } from 'zod'
import type { ScientificLogicalType } from './scientific-sheet-data'
import { parseDuration, parseTimeOfDay } from './time-duration'

export const SHEETBASE_LITERAL_PROFILE = 'sheetbase-literal-v1' as const

export type ScientificScalar = string | number | boolean | null

export type LiteralCodecResult =
  | { ok: true; value: ScientificScalar }
  | { ok: false; code: 'VALUE'; message: string }

const DAY = 86_400_000

export const SCIENTIFIC_SERIAL_EPOCH_MS = Date.UTC(1899, 11, 30)
const NULL_DATE = SCIENTIFIC_SERIAL_EPOCH_MS
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/

const timestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/

const literalTextInput = z.unknown().transform((value) => String(value))
const stringInput = z.string()
const booleanInput = z.boolean()

const numberInput = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

function utc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
) {
  const value = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute,
    second,
    millisecond,
  )

  const check = new Date(value)

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    throw new Error('Invalid ISO date/time components.')

  return value
}

function dateSerial(value: string) {
  const match = datePattern.exec(value)

  if (!match) throw new Error('Date must be ISO YYYY-MM-DD.')

  return (
    (utc(Number(match[1]), Number(match[2]), Number(match[3])) - NULL_DATE) /
    DAY
  )
}

function timestampSerial(value: string) {
  const match = timestampPattern.exec(value)

  if (!match)
    throw new Error('Timestamp must be RFC 3339 with an explicit offset.')

  const fraction = z.string().safeParse(match[7]).data ?? ''
  const milliseconds = Number(fraction.padEnd(3, '0'))

  let instant = utc(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
    milliseconds,
  )

  if (match[8] !== 'Z') {
    const offsetHours = Number(match[8].slice(1, 3)),
      offsetMinutes = Number(match[8].slice(4))

    if (offsetHours > 23 || offsetMinutes > 59)
      throw new Error('Timestamp has an invalid UTC offset.')
    const sign = match[8][0] === '+' ? 1 : -1
    instant -= sign * (offsetHours * 60 + offsetMinutes) * 60_000
  }

  return (instant - NULL_DATE) / DAY
}

function safeNumber(text: string, integer: boolean) {
  if (integer && !/^[+-]?\d+$/.test(text))
    throw new Error('Integer input is not an integer.')

  if (!integer && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(text))
    throw new Error('Decimal input is not numeric.')

  const digits = text
    .replace(/^[+-]/, '')
    .split(/[Ee]/)[0]
    .replace('.', '')
    .replace(/^0+/, '')

  if (digits.length > 15)
    throw new Error('Numeric input has more than 15 significant digits.')
  const number = Number(text)

  if (!Number.isFinite(number) || (integer && !Number.isSafeInteger(number)))
    throw new Error('Numeric input is outside the safe range.')

  return number
}

export function encodeScientificLiteral<Value>(
  type: ScientificLogicalType,

  value: Value,
): ScientificScalar {
  if (value === null || value === undefined) return null

  switch (type) {
    case 'text':
    case 'category':
    case 'reference':
    case 'person':
      return literalTextInput.parse(value)
    case 'well':
      return wellFromText(literalTextInput.parse(value))
    case 'integer':
      return safeNumber(literalTextInput.parse(value), true)
    case 'decimal':
      return safeNumber(literalTextInput.parse(value), false)
    case 'boolean': {
      const parsed = booleanInput.safeParse(value)

      if (!parsed.success) throw new Error('Boolean input must be a Boolean.')

      return parsed.data
    }

    case 'date':
      return dateSerial(literalTextInput.parse(value))
    case 'timestamp':
      return timestampSerial(literalTextInput.parse(value))
    case 'time':
      return timeSerial(literalTextInput.parse(value))
    case 'duration':
      return durationSeconds(value)
  }
}

function timeSerial(value: string) {
  const canonical = parseTimeOfDay(value)

  if (!canonical) throw new Error('Time must be HH:MM or HH:MM:SS.')
  const [hours, minutes, seconds] = canonical.split(':').map(Number)

  return (hours * 3_600 + minutes * 60 + seconds) / 86_400
}

function durationSeconds<Value>(value: Value) {
  const seconds = numberInput.safeParse(value)

  if (!seconds.success || parseDuration(seconds.data) === null)
    throw new Error('Duration must be a number of seconds, zero or more.')

  return seconds.data
}

function timeFromSerial(serial: number) {
  const total = Math.round((((serial % 1) + 1) % 1) * 86_400) % 86_400
  const pad = (n: number) => String(n).padStart(2, '0')

  return `${pad(Math.floor(total / 3_600))}:${pad(Math.floor((total % 3_600) / 60))}:${pad(total % 60)}`
}

export function normalizeEngineScalar(
  value: ScientificScalar | Date,
): ScientificScalar
export function normalizeEngineScalar<Value>(value: Value): Value | number
export function normalizeEngineScalar<Value>(value: Value): Value | number {
  if (value instanceof Date) return (value.getTime() - NULL_DATE) / DAY

  return value
}

const isoDate = (serial: number) =>
  new Date(NULL_DATE + serial * DAY).toISOString().slice(0, 10)

const isoTimestamp = (serial: number) =>
  new Date(NULL_DATE + serial * DAY).toISOString()

export function decodeScientificResult<Value>(
  type: ScientificLogicalType,

  value: Value,
  categoryOptionIds?: readonly string[],
): LiteralCodecResult {
  if (value === null) return { ok: true, value: null }

  try {
    switch (type) {
      case 'text':
      case 'person': {
        const text = stringInput.safeParse(value)

        if (!text.success) throw new Error('Expected text result.')

        return { ok: true, value: text.data }
      }

      case 'well': {
        const text = stringInput.safeParse(value)
        const well = text.success ? parseWellPosition(text.data) : null

        if (well === null) throw new Error('Expected a well position.')

        return { ok: true, value: well }
      }

      case 'reference': {
        const text = stringInput.safeParse(value)

        if (!text.success) throw new Error('Expected reference UUID result.')

        return { ok: true, value: text.data }
      }

      case 'category': {
        const text = stringInput.safeParse(value)

        if (!text.success) throw new Error('Expected category UUID result.')

        if (!categoryOptionIds?.includes(text.data))
          throw new Error('Expected an active option of the target category.')

        return { ok: true, value: text.data }
      }

      case 'boolean': {
        const parsed = booleanInput.safeParse(value)

        if (!parsed.success) throw new Error('Expected Boolean result.')

        return { ok: true, value: parsed.data }
      }

      case 'integer': {
        const number = numberInput.safeParse(value)

        if (!number.success || !Number.isSafeInteger(number.data))
          throw new Error('Expected a safe integer result.')

        return { ok: true, value: number.data }
      }

      case 'decimal': {
        const number = numberInput.safeParse(value)

        if (
          !number.success ||
          !Number.isFinite(number.data) ||
          String(number.data).replace(/\D/g, '').length > 15
        )
          throw new Error('Expected a safe decimal result.')

        return { ok: true, value: number.data }
      }

      case 'date': {
        const number = numberInput.safeParse(value)

        if (
          !number.success ||
          !Number.isFinite(number.data) ||
          !Number.isInteger(number.data)
        )
          throw new Error('Expected an integral date serial.')

        return { ok: true, value: isoDate(number.data) }
      }

      case 'timestamp': {
        const number = numberInput.safeParse(value)

        if (!number.success || !Number.isFinite(number.data))
          throw new Error('Expected a timestamp serial.')

        return { ok: true, value: isoTimestamp(number.data) }
      }

      case 'time': {
        const number = numberInput.safeParse(value)

        if (!number.success || !Number.isFinite(number.data))
          throw new Error('Expected a time of day serial.')

        return { ok: true, value: timeFromSerial(number.data) }
      }

      case 'duration': {
        const number = numberInput.safeParse(value)

        if (!number.success || parseDuration(number.data) === null)
          throw new Error('Expected a duration of zero or more seconds.')

        return { ok: true, value: number.data }
      }
    }
  } catch (error) {
    return {
      ok: false,
      code: 'VALUE',
      message: error instanceof Error ? error.message : 'Invalid result.',
    }
  }
}
