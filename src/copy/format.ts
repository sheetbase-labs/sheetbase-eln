import { z } from 'zod'

import type { CatalogueTree, CopyValue, Message, PluralMessage } from './types'

const pluralRules = new Map<string, Intl.PluralRules>()
const numberFormats = new Map<string, Intl.NumberFormat>()

function rulesFor(locale: string) {
  let rules = pluralRules.get(locale)

  if (!rules) {
    rules = new Intl.PluralRules(locale)
    pluralRules.set(locale, rules)
  }

  return rules
}

function numberFormatFor(locale: string) {
  let format = numberFormats.get(locale)

  if (!format) {
    format = new Intl.NumberFormat(locale)
    numberFormats.set(locale, format)
  }

  return format
}

export function isMessage(
  value: Message | CatalogueTree | null | undefined,
): value is Message {
  if (value === null || value === undefined) return false

  if (!(value instanceof Object)) return true

  return 'other' in value
}

export function isPlural(message: Message): message is PluralMessage {
  return message instanceof Object
}

const nativeNumber = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

function isNumberValue(value: CopyValue): value is number {
  return nativeNumber.safeParse(value).success
}

const copyValueSchema = z.union([z.string(), z.number()])

export function isCopyValue(value: unknown): value is CopyValue {
  return copyValueSchema.safeParse(value).success
}

export function selectPlural(
  locale: string,
  message: PluralMessage,
  count: number,
): string {
  if (count === 0 && message.zero !== undefined) return message.zero
  const category = rulesFor(locale).select(count)

  return message[category] ?? message.other
}

export function formatValue(locale: string, value: CopyValue): string {
  return isNumberValue(value) ? numberFormatFor(locale).format(value) : value
}

export function interpolate(
  locale: string,
  text: string,
  values: Readonly<Record<string, CopyValue>> | undefined,
): string {
  if (!values) return text

  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? formatValue(locale, values[name]) : whole,
  )
}

const PSEUDO = new Map(
  Object.entries({
    a: 'á',
    b: 'ƀ',
    c: 'ç',
    d: 'ð',
    e: 'é',
    f: 'ƒ',
    g: 'ĝ',
    h: 'ĥ',
    i: 'í',
    j: 'ĵ',
    k: 'ķ',
    l: 'ļ',
    m: 'ɱ',
    n: 'ñ',
    o: 'ó',
    p: 'þ',
    r: 'ŕ',
    s: 'š',
    t: 'ţ',
    u: 'ú',
    w: 'ŵ',
    y: 'ý',
    z: 'ž',
    A: 'Á',
    B: 'Ɓ',
    C: 'Ç',
    D: 'Ð',
    E: 'É',
    F: 'Ƒ',
    G: 'Ĝ',
    H: 'Ĥ',
    I: 'Í',
    J: 'Ĵ',
    K: 'Ķ',
    L: 'Ļ',
    M: 'Ṁ',
    N: 'Ñ',
    O: 'Ó',
    P: 'Þ',
    R: 'Ŕ',
    S: 'Š',
    T: 'Ţ',
    U: 'Ú',
    W: 'Ŵ',
    Y: 'Ý',
    Z: 'Ž',
  }),
)

export function pseudo(text: string): string {
  let letters = 0

  const body = text.replace(/\{\w+\}|<\/?\w+>|[A-Za-z]/g, (token) => {
    if (token.length !== 1) return token
    letters += 1

    return PSEUDO.get(token) ?? token
  })

  return `⟦${body}${'·'.repeat(Math.ceil(letters / 3))}⟧`
}
