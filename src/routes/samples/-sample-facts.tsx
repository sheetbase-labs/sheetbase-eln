import type { RecordFact } from '#/components/record-page/record-page'
import type { SampleRecord } from '#/lib/samples'
import { t } from '#/copy'

/** Amount and place lead the Details tab, so the header leaves them out. */
export function sampleFacts(sample: SampleRecord): RecordFact[] {
  if (!sample.sampleType) return []

  return [
    { label: t('library.samples.record.typeFact'), value: sample.sampleType },
  ]
}
