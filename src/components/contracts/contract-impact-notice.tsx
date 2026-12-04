import { Link } from '@tanstack/react-router'

import { t } from '#/copy'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { contractImpact } from '#/lib/data-contracts/impact'
import { describeRule, kindLabel } from '#/lib/data-contracts/rules'
import type { ContractTarget } from '#/lib/data-contracts/types'
import { useContractForTarget } from './contract-data'

type ContractFieldDraft = Parameters<typeof contractImpact>[1][number]

export function ContractImpactNotice({
  target,
  nextFields,
  modelId,
}: {
  target: ContractTarget
  nextFields: ContractFieldDraft[]
  modelId: string
}) {
  const contract = useContractForTarget(target)

  if (!contract.data || contract.data.lifecycle === 'retired') return null
  const impacts = contractImpact(contract.data.rules, nextFields)

  if (impacts.length === 0) return null

  return (
    <Notice
      tone="warn"
      title={t('contracts.impact.title')}
      className="mb-4"
      action={
        <Button
          size="sm"
          nativeButton={false}
          render={<Link to="/models/$modelId/contract" params={{ modelId }} />}
        >
          {t('contracts.impact.contract')}
        </Button>
      }
    >
      <p>{t('contracts.impact.body')}</p>
      <ul className="mt-1 list-disc pl-5">
        {impacts.map(({ rule, reason }) => (
          <li key={rule.id}>
            {t(
              reason === 'removed'
                ? 'contracts.impact.removed'
                : reason === 'not_number'
                  ? 'contracts.impact.notNumber'
                  : 'contracts.impact.unitChanged',
              {
                rule: `${kindLabel(rule.kind)} (${describeRule(rule)})`,
                field: rule.field ?? '',
              },
            )}
          </li>
        ))}
      </ul>
    </Notice>
  )
}
