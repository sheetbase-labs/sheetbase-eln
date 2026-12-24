import { EmptyState } from '#/components/ui/empty-state'
import { SectionHeading } from '#/components/ui/section-heading'
import { Select } from '#/components/ui/select'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { t } from '#/copy'
import { updateDraft, valueRowKey } from '#/lib/move-in/draft'
import type { MoveDraft, ValueRow } from '#/lib/move-in/draft'
import type { MoveTarget } from '#/lib/move-in/kinds'
import { formatCount } from '#/lib/move-in/format'
import { valueKey } from '#/lib/move-in/values'
import { usePhone } from '#/lib/use-phone'
import { choiceToValue, optionsFor, valueToChoice } from './move-options'
import type { MoveOptions } from './move-options'

const FIELD: Partial<Record<MoveTarget, () => string>> = {
  type: () => t('moveIn.values.targets.type'),
  firstMadeBy: () => t('moveIn.values.targets.firstMadeBy'),
  project: () => t('moveIn.values.targets.project'),
  role: () => t('moveIn.values.targets.role'),
  storageKind: () => t('moveIn.values.targets.storageKind'),
}

/** Values that name a person or project the files bring in themselves. */
function movedValues(draft: MoveDraft): ReadonlySet<string> {
  const out = new Set<string>()

  for (const file of draft.files) {
    if (file.kind !== 'people' && file.kind !== 'projects') continue
    const target = file.kind === 'people' ? 'firstMadeBy' : 'project'

    file.columns.forEach((column, i) => {
      if (!['name', 'email', 'oldId'].includes(column.target)) return

      for (const row of file.rows) {
        const value = row.at(i)?.trim()

        if (value) out.add(`${target}:${valueKey(value)}`)
      }
    })
  }

  return out
}

const fieldName = (target: MoveTarget) => FIELD[target]?.() ?? target

function BecomesSelect({
  row,
  draft,
  options,
  moved,
  onChoose,
}: {
  row: ValueRow
  draft: MoveDraft
  options: MoveOptions
  moved: ReadonlySet<string>
  onChoose: (row: ValueRow, value: string) => void
}) {
  const label = row.spellings[0] ?? ''

  return (
    <Select
      size="sm"
      aria-label={`${fieldName(row.target)}: ${label}`}
      value={
        choiceToValue(draft.choices.get(valueRowKey(row))) ||
        (moved.has(`${row.target}:${row.key}`) ? 'moved' : '')
      }
      onChange={(e) => onChoose(row, e.target.value)}
    >
      <option value="" disabled>
        —
      </option>
      {moved.has(`${row.target}:${row.key}`) ? (
        <option value="moved">{t('moveIn.values.moved')}</option>
      ) : null}
      {optionsFor(row.target, options).map((o) => (
        <option key={o.id} value={`e:${o.id}`}>
          {row.target === 'firstMadeBy'
            ? t('moveIn.values.member', { label: o.label })
            : t('moveIn.values.existing', { label: o.label })}
        </option>
      ))}
      {row.target === 'firstMadeBy' ? (
        <option value="former">{t('moveIn.values.former', { label })}</option>
      ) : (
        <option value="new">
          {row.target === 'type'
            ? t('moveIn.values.newTerm', { label })
            : t('moveIn.values.newItem', { label })}
        </option>
      )}
      <option value="empty">{t('moveIn.values.leaveEmpty')}</option>
    </Select>
  )
}

export function ValuesStep({
  draft,
  rows,
  options,
}: {
  draft: MoveDraft
  rows: readonly ValueRow[]
  options: MoveOptions
}) {
  const moved = movedValues(draft)
  const phone = usePhone()

  const choose = (row: ValueRow, value: string) =>
    updateDraft((d) => {
      const choices = new Map(d.choices)
      const choice = valueToChoice(value, row, options)

      if (choice) choices.set(valueRowKey(row), choice)
      else choices.delete(valueRowKey(row))

      return { ...d, choices }
    })

  return (
    <div className="flex flex-col gap-4 px-4 py-6 md:px-6">
      <SectionHeading description={t('moveIn.values.intro')}>
        {t('moveIn.values.heading')}
      </SectionHeading>

      {rows.length === 0 ? (
        <EmptyState title={t('moveIn.values.none')} />
      ) : phone ? (
        <TableBox>
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((row) => (
              <li key={valueRowKey(row)} className="flex flex-col gap-2 p-3">
                <p className="text-prose">{row.spellings.join(', ')}</p>
                <p className="text-caption text-fg-muted">
                  {t('moveIn.values.fieldRows', {
                    field: fieldName(row.target),
                    count: formatCount(row.rows),
                  })}
                </p>
                <BecomesSelect
                  row={row}
                  draft={draft}
                  options={options}
                  moved={moved}
                  onChoose={choose}
                />
              </li>
            ))}
          </ul>
        </TableBox>
      ) : (
        <TableBox>
          <Table caption={t('moveIn.steps.values')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('moveIn.values.field')}</TableHead>
                <TableHead>{t('moveIn.values.inFiles')}</TableHead>
                <TableHead align="right">{t('moveIn.values.rows')}</TableHead>
                <TableHead>{t('moveIn.values.becomes')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                return (
                  <TableRow key={valueRowKey(row)}>
                    <TableCell className="text-fg-muted">
                      {fieldName(row.target)}
                    </TableCell>
                    <TableCell className="max-w-72 truncate">
                      {row.spellings.join(', ')}
                    </TableCell>
                    <TableCell align="right">{formatCount(row.rows)}</TableCell>
                    <TableCell>
                      <BecomesSelect
                        row={row}
                        draft={draft}
                        options={options}
                        moved={moved}
                        onChoose={choose}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableBox>
      )}
    </div>
  )
}
