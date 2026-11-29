import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { Section, DescriptionList } from '#/components/ui/layout'
import { AddedFields } from '#/components/models/added-fields'
import { t } from '#/copy'

import type { PropertyItem } from './-sample-property-items'

/**
 * The two-column Properties and Storage and release block, with the model's
 * added fields beside them and a toggle that reveals the fields left empty.
 */
export function SamplePropertySections({
  sampleId,
  propertyItems,
  storageItems,
}: {
  sampleId: string
  propertyItems: PropertyItem[]
  storageItems: PropertyItem[]
}) {
  // Most properties start empty, so they sit behind a toggle instead of a
  // column of dashes.
  const [showEmpty, setShowEmpty] = useState(false)

  const hideEmpty = (items: PropertyItem[]) =>
    showEmpty ? items : items.filter(([, value]) => value !== '—')

  const shownProperties = hideEmpty(propertyItems)
  const shownStorage = hideEmpty(storageItems)

  const emptyCount = [...propertyItems, ...storageItems].filter(
    ([, value]) => value === '—',
  ).length

  return (
    <>
      <div className="grid gap-x-10 gap-y-[26px] md:grid-cols-2">
        {/* A heading with nothing under it says nothing: a group whose
            values are all empty waits behind the toggle with them. */}
        {/* The model's own fields sit in the same group as the built-in
            ones, so a sample has one Properties list, not two. */}
        <Section title={t('library.samples.summary.properties')}>
          {shownProperties.length > 0 ? (
            <DescriptionList labelWidth={104} items={shownProperties} />
          ) : null}
          <AddedFields
            modelKey="sample"
            objectId={sampleId}
            variant="bare"
            labelWidth={104}
          />
        </Section>
        {shownStorage.length > 0 ? (
          <Section title={t('library.samples.summary.storageAndRelease')}>
            <DescriptionList labelWidth={104} items={shownStorage} />
          </Section>
        ) : null}
      </div>

      {emptyCount > 0 ? (
        <div>
          <Button variant="quiet" onClick={() => setShowEmpty(!showEmpty)}>
            {showEmpty
              ? t('library.samples.summary.hideEmptyFields')
              : t('library.samples.summary.showEmptyFields', { emptyCount })}
          </Button>
        </div>
      ) : null}
    </>
  )
}
