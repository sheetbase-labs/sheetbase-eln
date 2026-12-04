import type { AddSampleDataResult } from '#/lib/sample-data'
import { t } from '#/copy'

export function describeSampleDataFailure(
  result: Extract<AddSampleDataResult, { ok: false }>,
): string {
  return result.reason === 'loading'
    ? t('settings.sampleData.slow')
    : t('settings.sampleData.elsewhere')
}
