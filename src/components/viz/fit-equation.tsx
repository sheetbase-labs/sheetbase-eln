import { Fragment } from 'react'

import { cn } from '#/lib/utils'

/**
 * A fitted equation set as maths: fractions stacked, powers raised, numbers to
 * four figures. A screen reader and the title get the full-precision text.
 */
export function FitEquation({
  equation,
  className,
}: {
  equation: string
  className?: string
}) {
  return (
    <span
      title={equation}
      className={cn('num relative inline-flex text-body text-fg', className)}
    >
      <span className="sr-only">{equation}</span>
      <span aria-hidden className="inline-flex flex-wrap items-center gap-x-1">
        <EquationPart text={equation.replaceAll(' - ', ' − ')} />
      </span>
    </span>
  )
}

interface Fraction {
  before: string
  over: string
  under: string
}

function withoutBrackets(text: string): string {
  if (!text.startsWith('(') || !text.endsWith(')')) return text
  let depth = 0

  for (let at = 0; at < text.length - 1; at += 1) {
    if (text[at] === '(') depth += 1

    if (text[at] === ')') depth -= 1

    if (depth === 0) return text
  }

  return text.slice(1, -1)
}

/** The last "a / b" outside any bracket, with what comes before it. */
function splitFraction(text: string): Fraction | null {
  let depth = 0
  let start = 0
  let slash = -1

  for (let at = 0; at < text.length; at += 1) {
    const here = text[at]

    if (here === '(') depth += 1
    else if (here === ')') depth -= 1
    else if (depth === 0 && /^ [=+−] /.test(text.slice(at, at + 3)))
      start = at + 3
    else if (depth === 0 && text.startsWith(' / ', at)) slash = at
  }

  if (slash < start) return null

  return {
    before: text.slice(0, start),
    over: withoutBrackets(text.slice(start, slash)),
    under: withoutBrackets(text.slice(slash + 3)),
  }
}

function EquationPart({ text }: { text: string }) {
  const fraction = splitFraction(text)

  if (!fraction) return <Terms text={text} />

  return (
    <>
      <Terms text={fraction.before} />
      <span className="inline-flex flex-col items-center text-label leading-5">
        <span className="border-b border-fg-muted px-1">
          <Terms text={fraction.over} />
        </span>
        <span className="px-1">
          <Terms text={fraction.under} />
        </span>
      </span>
    </>
  )
}

const TERM =
  /\^\(([^()]*)\)|\^([-−]?[\d.]+(?:e[-+]?\d+)?)|([\d.]+(?:e[-+]?\d+)?)|\b([xy])\b/gi

/** Which of the pattern's groups matched; the others are empty. */
function termOf(match: RegExpExecArray) {
  return {
    raised: match.at(1) ?? match.at(2),
    number: match.at(3),
    variable: match.at(4),
  }
}

function Terms({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let from = 0

  for (const match of text.matchAll(TERM)) {
    const [whole] = match
    const { raised, number, variable } = termOf(match)
    parts.push(text.slice(from, match.index))
    from = match.index + whole.length

    if (raised)
      parts.push(
        <sup className="text-micro leading-none">
          <Terms text={raised.replace(/^-/, '−')} />
        </sup>,
      )
    else if (number) parts.push(fourFigures(number))
    else parts.push(<i>{variable}</i>)
  }

  parts.push(text.slice(from))

  return (
    <span className="whitespace-pre-wrap">
      {parts.map((part, index) => (
        <Fragment key={index}>{part}</Fragment>
      ))}
    </span>
  )
}

function fourFigures(number: string): string {
  const value = Number(number)

  return Number.isFinite(value)
    ? Number(value.toPrecision(4)).toString().replace('-', '−')
    : number
}
