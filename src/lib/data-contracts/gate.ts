import { t } from '#/copy'
import { kindLabel } from './rules'
import type { ContractGateReport, ContractRuleResult } from './types'

export function blockingResults(
  report: ContractGateReport,
): ContractRuleResult[] {
  return (report.results ?? []).filter(
    (result) => result.status === 'fail' && result.mode === 'block',
  )
}

export function describeGateBlock(report: ContractGateReport): string {
  const problems = blockingResults(report).map((result) =>
    result.field
      ? t('contracts.pipeline.problem', {
          rule: kindLabel(result.kind),
          field: result.field,
        })
      : t('contracts.pipeline.problemNoField', {
          rule: kindLabel(result.kind),
        }),
  )

  return t('contracts.pipeline.blocked', {
    contract: report.contractName ?? '',
    problems: problems.join(', '),
  })
}
