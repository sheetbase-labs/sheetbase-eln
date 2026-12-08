const NUMBER = /^[-+]?(\d+([.,]\d+)?|[.,]\d+)(e[-+]?\d+)?%?$/i

/**
 * Whether the first row of a pasted block is a row of column names: every cell
 * is filled in with text rather than a number, and the rows under it carry at
 * least one number (so a block of plain words is left as data).
 */
export function looksLikeHeaderRow(block: string[][]): boolean {
  if (block.length < 2) return false

  const [first, ...rest] = block

  const cells = first.map((cell) => cell.trim())

  if (cells.some((cell) => cell === '' || NUMBER.test(cell))) return false

  if (new Set(cells.map((cell) => cell.toLowerCase())).size !== cells.length) {
    return false
  }

  return rest.some((row) => row.some((cell) => NUMBER.test(cell.trim())))
}
