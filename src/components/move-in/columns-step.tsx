import { useState } from 'react'

import { Notice } from '#/components/ui/alert'
import { Select } from '#/components/ui/select'
import { SectionHeading } from '#/components/ui/section-heading'
import { Tabs } from '#/components/ui/tabs'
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
import type { MoveFile } from '#/lib/move-in/check'
import { REQUIRED_TARGETS } from '#/lib/move-in/kinds'
import type { MoveTarget } from '#/lib/move-in/kinds'
import { targetsFor, withTarget } from '#/lib/move-in/files'
import { updateDraft } from '#/lib/move-in/draft'
import type { MoveDraft } from '#/lib/move-in/draft'
import { formatCount } from '#/lib/move-in/format'
import type { DateOrder } from '#/lib/move-in/values'
import { usePhone } from '#/lib/use-phone'
import { kindLabel } from '#/lib/move-in/report'

const targetLabel = (target: MoveTarget) =>
  t(`moveIn.columns.targets.${target}` as const)

/** The first non-empty value of a column, to show what it holds. */
const example = (file: MoveFile, index: number) =>
  file.rows.map((r) => (r[index] ?? '').trim()).find(Boolean) ?? '—'

const DATE_ORDERS: readonly DateOrder[] = ['day-first', 'month-first']

const isEmpty = (file: MoveFile, index: number) =>
  file.rows.every((r) => !(r[index] ?? '').trim())

/** A key for each header; two columns can share a name. */
function headerKeys(headers: readonly string[]) {
  const seen = new Map<string, number>()

  return headers.map((header, index) => {
    const times = (seen.get(header) ?? 0) + 1

    seen.set(header, times)

    return { key: `${header}#${times}`, header, index }
  })
}

function GoesTo({
  file,
  header,
  index,
  onChange,
}: {
  file: MoveFile
  header: string
  index: number
  onChange: (next: MoveFile) => void
}) {
  return (
    <Select
      size="sm"
      aria-label={header}
      value={file.columns[index]?.target ?? 'skip'}
      onChange={(e) => {
        const target = targetsFor(file).find((item) => item === e.target.value)

        if (target) onChange(withTarget(file, index, target))
      }}
    >
      {targetsFor(file).map((target) => (
        <option key={target} value={target}>
          {target === 'skip' && isEmpty(file, index)
            ? t('moveIn.columns.skipEmpty')
            : targetLabel(target)}
        </option>
      ))}
    </Select>
  )
}

export function ColumnsStep({ draft }: { draft: MoveDraft }) {
  const [pick, setPick] = useState(draft.files[0]?.id ?? '')
  const file = draft.files.find((f) => f.id === pick) ?? draft.files.at(0)
  const phone = usePhone()

  if (!file) return null

  const hasDates = file.columns.some((c) => c.target === 'firstMadeOn')

  const replace = (next: MoveFile) =>
    updateDraft((d) => ({
      ...d,
      files: d.files.map((f) => (f.id === next.id ? next : f)),
    }))

  return (
    <div className="flex flex-col gap-4 px-4 py-6 md:px-6">
      {draft.files.length > 1 ? (
        <Tabs
          mode="state"
          label={t('moveIn.steps.columns')}
          variant="segment"
          value={file.id}
          onValueChange={setPick}
          items={draft.files.map((f) => ({ key: f.id, label: f.name }))}
        />
      ) : null}

      <SectionHeading
        description={t('moveIn.columns.summary', {
          count: formatCount(file.rows.length),
        })}
      >
        {t('moveIn.columns.heading', {
          file: file.name,
          kind: kindLabel(file.kind),
        })}
      </SectionHeading>

      {phone ? (
        <TableBox>
          <ul className="flex flex-col divide-y divide-border">
            {headerKeys(file.headers).map(({ key, header, index }) => (
              <li key={key} className="flex flex-col gap-2 p-3">
                <p className="font-medium">{header}</p>
                <p className="truncate text-caption text-fg-muted">
                  {example(file, index)}
                </p>
                <GoesTo
                  file={file}
                  header={header}
                  index={index}
                  onChange={replace}
                />
              </li>
            ))}
          </ul>
        </TableBox>
      ) : (
        <TableBox>
          <Table caption={t('moveIn.steps.columns')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('moveIn.columns.column')}</TableHead>
                <TableHead>{t('moveIn.columns.example')}</TableHead>
                <TableHead>{t('moveIn.columns.goesTo')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {headerKeys(file.headers).map(({ key, header, index }) => (
                <TableRow key={key}>
                  <TableCell className="font-medium">{header}</TableCell>
                  <TableCell className="max-w-64 truncate text-fg-muted">
                    {example(file, index)}
                  </TableCell>
                  <TableCell>
                    <GoesTo
                      file={file}
                      header={header}
                      index={index}
                      onChange={replace}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableBox>
      )}

      {hasDates ? (
        <div className="max-w-xs">
          <Select
            aria-label={t('moveIn.columns.dates')}
            value={file.dateOrder ?? ''}
            onChange={(e) =>
              replace({
                ...file,
                dateOrder: DATE_ORDERS.find((o) => o === e.target.value),
              })
            }
          >
            <option value="">{t('moveIn.columns.dates')}</option>
            <option value="day-first">{t('moveIn.columns.dayFirst')}</option>
            <option value="month-first">
              {t('moveIn.columns.monthFirst')}
            </option>
          </Select>
        </div>
      ) : null}

      {draft.files
        .filter((f) =>
          REQUIRED_TARGETS[f.kind].every(
            (target) => !f.columns.some((c) => c.target === target),
          ),
        )
        .map((f) => (
          <Notice key={f.id} tone="warn">
            {t('moveIn.columns.needName', { file: f.name })}
          </Notice>
        ))}

      <Notice tone="info">{t('moveIn.columns.note')}</Notice>
    </div>
  )
}
