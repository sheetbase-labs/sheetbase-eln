import { useQuery } from '@tanstack/react-query'

import { ObjectLink } from '#/components/ui/object-link'
import {
  EditPropertiesButton,
  RecordProperties,
} from '#/components/record-page/record-side-panel'
import type { RecordProperty } from '#/components/record-page/record-side-panel'
import {
  computeSampleHold,
  formatHoldDate,
} from '#/components/samples/sample-hold-data'
import { describeReleaseChecks } from '#/components/samples/sample-state'
import { deriveSampleVolumeSummary, fetchSampleEvents } from '#/lib/samples'
import type { SampleRecord } from '#/lib/samples'
import { notebookDataClient } from '#/lib/notebook-data'
import { sampleEventsQueryKey } from '#/routes/samples/-sample-keys'
import { t } from '#/copy'

import {
  AddedFields,
  useAddedFieldItems,
  useAddedFieldsEditable,
} from '#/components/models/added-fields'
import { useSampleFieldsEdit } from './-sample-fields-edit'
import {
  samplePropertyItems,
  sampleStorageItems,
} from './-sample-property-items'

/**
 * The header already carries the current volume and the location, so the
 * Properties list leaves them out rather than say them twice.
 */
const IN_HEADER = new Set<string>([
  t('library.samples.summary.currentVolume'),
  t('library.samples.summary.location'),
])

export function SampleSideProperties({
  sample,
  project,
  onEdit,
}: {
  sample: SampleRecord
  project: { id: string; title: string } | null
  onEdit?: () => void
}) {
  const { open: fieldsOpen, setOpen: setFieldsOpen } = useSampleFieldsEdit()
  const fieldsEditable = useAddedFieldsEditable('sample', sample.id)

  const ownFields = useAddedFieldItems('sample', sample.id)

  const events = useQuery({
    queryKey: sampleEventsQueryKey(sample.id),
    queryFn: () => fetchSampleEvents(notebookDataClient, sample.id),
  })

  const eventsList = events.data ?? []

  const volume = deriveSampleVolumeSummary(sample, eventsList)
  const hold = computeSampleHold(sample)

  const holdLimit = hold
    ? t('library.samples.summary.daysFromHarvest', {
        expiry: formatHoldDate(hold.expiry),
        count: hold.totalDays,
      })
    : '—'

  const items: RecordProperty[] = [
    {
      label: t('library.samples.record.projectFact'),
      value: project ? (
        <ObjectLink kind="project" id={project.id}>
          {project.title}
        </ObjectLink>
      ) : null,
    },
    ...[
      ...samplePropertyItems({ volume }),
      ...sampleStorageItems({
        sample,
        holdLimit,
        releaseChecks: describeReleaseChecks(sample.releaseChecks) ?? '—',
      }),
    ].flatMap(([label, value]) =>
      IN_HEADER.has(label) ? [] : [{ label, value, wrap: true }],
    ),
    ...ownFields,
  ]

  return (
    <>
      <RecordProperties
        items={items}
        action={
          onEdit ? (
            <EditPropertiesButton
              onClick={onEdit}
              also={
                fieldsEditable
                  ? {
                      label: t('library.samples.record.editModelFields'),
                      onClick: () => setFieldsOpen(true),
                    }
                  : undefined
              }
            />
          ) : null
        }
      />
      <AddedFields
        modelKey="sample"
        objectId={sample.id}
        variant="dialogs"
        control={{ open: fieldsOpen, onOpenChange: setFieldsOpen }}
      />
    </>
  )
}
