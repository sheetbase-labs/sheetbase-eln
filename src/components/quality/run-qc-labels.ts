import { t } from '#/copy'
import type { QcRule } from '#/lib/run-qc'

export function ruleLabel(rule: QcRule): string {
  return t(`quality.runQc.rules.${rule}`)
}
