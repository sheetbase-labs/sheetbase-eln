import { StandardFonts } from 'pdf-lib'
import type { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib'

import { safeText } from '#/lib/client-portal-pdf'
import type { ReportRun } from './report-parts'

type Colour = ReturnType<typeof rgb>

const RAISED = new Map(
  Array.from('⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺', (c, i) => [c, '0123456789-+'[i]]),
)

const LOWERED = new Map(
  Array.from('₀₁₂₃₄₅₆₇₈₉₋₊', (c, i) => [c, '0123456789-+'[i]]),
)

const RAISED_SIZE = 0.66

export interface PdfFonts {
  regular: PDFFont
  bold: PDFFont
  italic: PDFFont
  boldItalic: PDFFont
  mono: PDFFont
  /** Greek letters and signs such as ≤, which the text fonts don't have. */
  symbol: PDFFont
}

export async function embedPdfFonts(pdf: PDFDocument): Promise<PdfFonts> {
  const [regular, bold, italic, boldItalic, mono, symbol] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold),
    pdf.embedFont(StandardFonts.HelveticaOblique),
    pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    pdf.embedFont(StandardFonts.Courier),
    pdf.embedFont(StandardFonts.Symbol),
  ])

  return { regular, bold, italic, boldItalic, mono, symbol }
}

interface Piece {
  text: string
  font: PDFFont
  scale: number
  lift: number
}

/** One or more pieces with no space between them, which stay together. */
type Word = Piece[]

export type PdfLine = Word[]

const characterSets = new WeakMap<PDFFont, Set<number>>()

function has(font: PDFFont, char: string): boolean {
  let known = characterSets.get(font)

  if (!known) {
    known = new Set(font.getCharacterSet())
    characterSets.set(font, known)
  }

  return known.has(char.codePointAt(0) ?? 0)
}

function fontOf(run: ReportRun, fonts: PdfFonts, bold: boolean): PDFFont {
  if (run.code) return fonts.mono
  const heavy = bold || run.bold

  if (run.italic) return heavy ? fonts.boldItalic : fonts.italic

  return heavy ? fonts.bold : fonts.regular
}

const PLAIN_POWER = /(?<![⁰⁴-⁹⁻⁺¹²³])[¹²³]+(?![⁰⁴-⁹⁻⁺])/g

/** Powers the text fonts can write themselves, so they still copy as powers. */
function plainPowers(text: string): Set<number> {
  return new Set(
    [...text.matchAll(PLAIN_POWER)].flatMap((match) =>
      Array.from(match[0], (_, index) => match.index + index),
    ),
  )
}

function pieceOf(
  char: string,
  font: PDFFont,
  fonts: PdfFonts,
  run: ReportRun,
  plain: boolean,
): Piece {
  if (plain) return { text: char, font, scale: 1, lift: 0 }
  const up = RAISED.get(char)
  const down = LOWERED.get(char)
  const text = up ?? down ?? char
  const raise = up ? 'sup' : down ? 'sub' : run.raise

  return {
    ...(has(font, text)
      ? { text, font }
      : has(fonts.symbol, text)
        ? { text, font: fonts.symbol }
        : { text: safeText(text), font }),
    scale: raise ? RAISED_SIZE : 1,
    lift: raise === 'sup' ? 0.36 : raise === 'sub' ? -0.12 : 0,
  }
}

function pieceWidth(piece: Piece, size: number): number {
  return piece.text
    ? piece.font.widthOfTextAtSize(piece.text, size * piece.scale)
    : 0
}

const wordWidth = (word: Word, size: number) =>
  word.reduce((sum, piece) => sum + pieceWidth(piece, size), 0)

const spaceWidth = (size: number) => size * 0.278

export function lineWidth(line: PdfLine, size: number): number {
  return (
    line.reduce((sum, word) => sum + wordWidth(word, size), 0) +
    spaceWidth(size) * Math.max(line.length - 1, 0)
  )
}

function append(word: Word, piece: Piece): void {
  const last = word.at(-1)

  if (
    last &&
    last.font === piece.font &&
    last.scale === piece.scale &&
    last.lift === piece.lift
  )
    last.text += piece.text
  else word.push(piece)
}

/** Breaks a text into lines that fit, keeping its bold and raised parts. */
export function wrapRuns(
  runs: ReportRun[],
  fonts: PdfFonts,
  {
    size,
    width,
    bold = false,
  }: { size: number; width: number; bold?: boolean },
): PdfLine[] {
  const lines: PdfLine[] = [[]]
  let word: Word = []

  const line = () => lines.at(-1) ?? []

  const endWord = () => {
    if (word.length === 0) return
    const next = [...line(), word]

    if (line().length > 0 && lineWidth(next, size) > width) lines.push([word])
    else line().push(word)
    word = []
  }

  for (const run of runs) {
    const font = fontOf(run, fonts, bold)

    const plain = plainPowers(run.text)
    let index = 0

    for (const char of run.text) {
      const isPlain = plain.has(index)

      index += char.length

      if (/\s/.test(char)) {
        endWord()

        if (char === '\n') lines.push([])
        continue
      }

      const piece = pieceOf(char, font, fonts, run, isPlain)

      if (wordWidth(word, size) + pieceWidth(piece, size) > width) endWord()
      append(word, piece)
    }
  }

  endWord()

  return lines
}

export function drawPdfLine(
  page: PDFPage,
  line: PdfLine,
  at: { x: number; y: number; size: number; color: Colour },
): void {
  let { x } = at

  for (const word of line) {
    for (const piece of word) {
      if (!piece.text) continue
      page.drawText(piece.text, {
        x,
        y: at.y + piece.lift * at.size,
        size: at.size * piece.scale,
        font: piece.font,
        color: at.color,
      })
      x += pieceWidth(piece, at.size)
    }

    x += spaceWidth(at.size)
  }
}
