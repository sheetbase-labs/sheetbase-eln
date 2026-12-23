import {
  columnToLetter,
  letterToColumn,
} from '#/components/sheet/formula-references'

export type TypedFormulaResult =
  | { ok: true; source: string }
  | { ok: false; reason: 'other_row' | 'unknown_column' | 'empty' }

/**
 * A formula typed into a cell reads the cells of its own row. The grid shows
 * the columns it refers to by id (`[id]7`); a calculation reads them by letter
 * and always from the first row, so this turns the typed text into that form.
 * A reference to another row cannot be a calculation, so it is refused.
 */
export function typedFormulaSource(input: {
  text: string
  rowNumber: number
  columnIds: readonly string[]
}): TypedFormulaResult {
  const text = input.text.trim()

  if (!text.startsWith('=') || text.length < 2)
    return { ok: false, reason: 'empty' }
  const failures: Array<'other_row' | 'unknown_column'> = []

  const source = text.replace(
    /"(?:[^"]|"")*"|'(?:[^']|'')*'|\[([0-9a-f-]{36})\]\$?(\d+)|(\$?)([A-Z]{1,3})\$?(\d+)(?![\d(])/g,
    (
      match: string,
      id: string | undefined,
      idRow: string | undefined,
      _dollar: string | undefined,
      letters: string | undefined,
      letterRow: string | undefined,
    ) => {
      if (id !== undefined && idRow !== undefined) {
        const index = input.columnIds.indexOf(id)

        if (index < 0) {
          failures.push('unknown_column')

          return match
        }

        if (Number(idRow) !== input.rowNumber) failures.push('other_row')

        return `${columnToLetter(index)}1`
      }

      if (letters !== undefined && letterRow !== undefined) {
        if (letterToColumn(letters) >= input.columnIds.length) {
          failures.push('unknown_column')

          return match
        }

        if (Number(letterRow) !== input.rowNumber) failures.push('other_row')

        return `${letters}1`
      }

      return match
    },
  )

  const failure = failures.at(0)

  return failure ? { ok: false, reason: failure } : { ok: true, source }
}
