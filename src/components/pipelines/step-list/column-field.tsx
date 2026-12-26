import { t } from '#/copy'
import { BoardInput, BoardSelect } from '#/features/pipelines/board/board'

/**
 * Picks a column from the rows a step gets. Until those are known, as before a
 * dataset is chosen, the name is typed.
 */
export function ColumnField({
  label,
  value,
  columns,
  onChange,
}: {
  label: string
  value: string
  columns: readonly string[]
  onChange: (column: string) => void
}) {
  if (!columns.length)
    return (
      <BoardInput
        mono
        className="w-[160px]"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )

  // A column an earlier step no longer gives stays in view, so it can be fixed.
  const gone = value !== '' && !columns.includes(value)

  return (
    <BoardSelect
      className="w-[160px]"
      aria-label={label}
      aria-invalid={gone || undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t('data.stepList.chooseColumn')}</option>
      {gone ? (
        <option value={value}>
          {t('data.stepList.columnGone', { column: value })}
        </option>
      ) : null}
      {columns.map((column) => (
        <option key={column} value={column}>
          {column}
        </option>
      ))}
    </BoardSelect>
  )
}
