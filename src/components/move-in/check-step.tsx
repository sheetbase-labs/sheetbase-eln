import { useState } from 'react'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { SectionHeading } from '#/components/ui/section-heading'
import { Skeleton } from '#/components/ui/skeleton'
import { Stat, StatList } from '#/components/ui/stat-list'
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
import { PROBLEM_FIXES, fixKey } from '#/lib/move-in/check'
import type { MoveCheck, MoveProblem, ProblemFix } from '#/lib/move-in/check'
import { updateDraft, withFix } from '#/lib/move-in/draft'
import type { MoveDraft } from '#/lib/move-in/draft'
import { formatCount } from '#/lib/move-in/format'

const MAX_ROWS_SHOWN = 20

export function CheckStep({
  draft,
  check,
  error,
}: {
  draft: MoveDraft
  check: MoveCheck | null
  error: string | null
}) {
  if (error)
    return (
      <Notice tone="bad">{t('moveIn.check.failed', { reason: error })}</Notice>
    )

  if (!check) {
    return (
      <div
        className="flex flex-col gap-3 px-4 py-6 md:px-6"
        aria-label={t('moveIn.check.checking')}
      >
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  const fileName = (id: string) =>
    draft.files.find((f) => f.id === id)?.name ?? ''

  return (
    <div className="flex flex-col gap-6 px-4 py-6 md:px-6">
      <StatList columns={4}>
        <Stat
          label={t('moveIn.check.ready')}
          value={formatCount(check.items.length)}
          tone="ok"
          size="title"
        />
        <Stat
          label={t('moveIn.check.needYou')}
          value={formatCount(check.needYou)}
          tone={check.needYou > 0 ? 'warn' : undefined}
          size="title"
        />
        <Stat
          label={t('moveIn.check.links')}
          value={formatCount(check.links)}
          size="title"
        />
        <Stat
          label={t('moveIn.check.alreadyIn')}
          value={formatCount(check.alreadyIn)}
          detail={t('moveIn.check.alreadyInDetail')}
          size="title"
        />
      </StatList>

      <Notice tone="info">{t('moveIn.check.full')}</Notice>

      {check.tooMany ? (
        <Notice tone="bad">{t('moveIn.check.tooMany')}</Notice>
      ) : null}

      <SectionHeading
        description={
          check.problems.length > 0 ? t('moveIn.check.problemsHint') : undefined
        }
      >
        {t('moveIn.check.problems')}
      </SectionHeading>

      {check.problems.length === 0 ? (
        <Notice tone="info">{t('moveIn.check.noProblems')}</Notice>
      ) : (
        <TableBox>
          <Table caption={t('moveIn.check.problems')}>
            <TableHeader>
              <TableRow>
                <TableHead align="right">{t('moveIn.check.rows')}</TableHead>
                <TableHead>{t('moveIn.check.problem')}</TableHead>
                <TableHead>{t('moveIn.check.file')}</TableHead>
                <TableHead align="right">{t('moveIn.check.fix')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {check.problems.map((problem) => (
                <ProblemRow
                  key={`${problem.fileId}:${problem.code}`}
                  problem={problem}
                  file={fileName(problem.fileId)}
                  draft={draft}
                />
              ))}
            </TableBody>
          </Table>
        </TableBox>
      )}
    </div>
  )
}

function ProblemRow({
  problem,
  file,
  draft,
}: {
  problem: MoveProblem
  file: string
  draft: MoveDraft
}) {
  const [open, setOpen] = useState(false)
  const applied = draft.fixes.get(fixKey(problem.fileId, problem.code))
  const fixes = PROBLEM_FIXES[problem.code]
  const count = problem.rows.length || problem.examples.length

  const apply = (fix: ProblemFix) =>
    updateDraft((d) => withFix(d, problem.fileId, problem.code, fix))

  const clear = () =>
    updateDraft((d) => {
      const next = new Map(d.fixes)

      next.delete(fixKey(problem.fileId, problem.code))

      return { ...d, fixes: next }
    })

  return (
    <>
      <TableRow>
        <TableCell align="right" className="h-auto py-1.5">
          {formatCount(count)}
        </TableCell>
        <TableCell className="h-auto whitespace-normal py-1.5">
          {t(`moveIn.check.problemNames.${problem.code}`)}
          {problem.examples.length > 0 ? (
            <span className="text-fg-muted">
              {' '}
              ({problem.examples.join(', ')})
            </span>
          ) : null}
        </TableCell>
        <TableCell className="h-auto py-1.5 text-fg-muted">{file}</TableCell>
        <TableCell align="right" className="h-auto whitespace-normal py-1.5">
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            {applied ? (
              <>
                <span className="text-fg-muted">
                  {t('moveIn.check.fixed', {
                    fix: t(`moveIn.check.fixes.${applied}`),
                  })}
                </span>
                <Button size="sm" variant="quiet" onClick={clear}>
                  {t('moveIn.check.undoFix')}
                </Button>
              </>
            ) : (
              <>
                {fixes.map((fix) => (
                  <Button key={fix} size="sm" onClick={() => apply(fix)}>
                    {t(`moveIn.check.fixes.${fix}`)}
                  </Button>
                ))}
                {problem.rows.length > 0 ? (
                  <Button
                    size="sm"
                    variant="quiet"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                  >
                    {open
                      ? t('moveIn.check.hideRows')
                      : t('moveIn.check.showRows')}
                  </Button>
                ) : null}
              </>
            )}
          </span>
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow>
          <TableCell />
          <TableCell colSpan={3} className="whitespace-normal text-fg-muted">
            {t('moveIn.check.rowNumbers', {
              rows: problem.rows.slice(0, MAX_ROWS_SHOWN).join(', '),
            })}
            {problem.rows.length > MAX_ROWS_SHOWN
              ? ` ${t('moveIn.check.moreRows', { count: problem.rows.length - MAX_ROWS_SHOWN })}`
              : ''}
          </TableCell>
        </TableRow>
      ) : null}
    </>
  )
}
