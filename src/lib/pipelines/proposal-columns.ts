type Rows<Cell> = readonly Readonly<Record<string, Cell>>[]

/** Which input row each one is, carried by `SELECT *`: not for a person to read. */
export const isRowColumn = (column: string): boolean =>
  column.startsWith('_sb_')

export const proposedColumns = <Cell>(rows: Rows<Cell>): string[] =>
  Object.keys(rows.at(0) ?? {}).filter((column) => !isRowColumn(column))

/**
 * The columns a person is shown before they decide. A stored proposal loses
 * the order the step gave its columns, so it is kept beside the rows; columns
 * with nothing in any row go last, so what there is to read comes first.
 */
export function columnsToShow<Cell>(
  rows: Rows<Cell>,
  order: readonly string[],
): string[] {
  const kept = new Set(proposedColumns(rows))

  const ordered = [...new Set([...order, ...kept])].filter((column) =>
    kept.has(column),
  )

  const filled = new Set(
    ordered.filter((column) =>
      rows.some((row) => row[column] !== null && row[column] !== undefined),
    ),
  )

  return [...filled, ...ordered.filter((column) => !filled.has(column))]
}
