import { t } from '#/copy'
import { PIPELINE_STEP_KINDS } from './step-kind-names'

/** `step_yield_per_run` as a person would write it. */
export function humaniseStepName(name: string): string {
  const words = name.replace(/_/g, ' ')

  return words.charAt(0).toUpperCase() + words.slice(1)
}

const GIVEN_BY_THE_APP = new RegExp(
  `^(analysis|transform|(${PIPELINE_STEP_KINDS.join('|')})_\\d+)$`,
)

const ONE_TABLE = /^select\s+(.+?)\s+from\s+"?(\w+)"?\s*;?$/i
const PLAIN_COLUMN = /^"?(\w+)"?$/

const list = new Intl.ListFormat('en-GB', { type: 'conjunction' })

function firstLine(statement: string): string {
  const line = statement
    .split('\n')
    .map((l) => l.trim())
    .find(
      (l) =>
        l &&
        !l.startsWith('import ') &&
        !l.startsWith('#') &&
        !l.startsWith('--'),
    )

  return (line ?? '').slice(0, 80)
}

/** What a plain one-table SELECT does; any other statement is its first line. */
export function describeStatement(statement: string): string {
  const match = ONE_TABLE.exec(statement.trim().replace(/\s+/g, ' '))

  if (!match) return firstLine(statement)

  const [, picked, table] = match
  const previous = table.toLowerCase() === 'previous'

  if (picked === '*')
    return previous
      ? t('data.stepList.everyRowBefore')
      : t('data.stepList.everyRowFrom', { table })

  const columns = picked.split(',').map((c) => PLAIN_COLUMN.exec(c.trim())?.[1])

  if (!columns.every((c) => c !== undefined)) return firstLine(statement)

  return previous
    ? t('data.stepList.keepsColumns', { columns: list.format(columns) })
    : t('data.stepList.columnsFrom', { columns: list.format(columns), table })
}

/** A code step is called what the person named it, not by its first line. */
export function codeStepTitle(step: {
  name: string
  statement: string
}): string {
  return GIVEN_BY_THE_APP.test(step.name)
    ? describeStatement(step.statement) || humaniseStepName(step.name)
    : humaniseStepName(step.name)
}
