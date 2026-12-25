import type { RecordFact } from '#/components/record-page/record-page'
import type { SampleRecord } from '#/lib/samples'
import { t } from '#/copy'

/** Three at most; the rest are in Properties, never in both. */
export function sampleFacts(sample: SampleRecord): RecordFact[] {
  const facts: (RecordFact | null)[] = [
    sample.quantity == null
      ? null
      : {
          label: t('library.samples.record.volumeFact'),
          value: [sample.quantity, sample.quantityUnit]
            .filter((part) => part != null)
            .join(' '),
        },
    sample.storageLocation
      ? {
          label: t('library.samples.record.locationFact'),
          value: sample.storageLocation,
        }
      : null,
    sample.sampleType
      ? {
          label: t('library.samples.record.typeFact'),
          value: sample.sampleType,
        }
      : null,
  ]

  return facts.filter((fact): fact is RecordFact => fact !== null)
}
