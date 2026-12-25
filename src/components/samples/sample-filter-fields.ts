import { useMemo } from 'react'
import type { SheetbaseField } from '@sheetbase-labs/sheetbase-shared'

import {
  choiceFilter,
  dateFilter,
  textFilter,
  useRecordFilterFields,
} from '#/components/inventory/list-filter-fields'
import { t } from '#/copy'
import { sampleStatus } from './samples-data'

/** The words the Status column shows, in the order a sample goes through them. */
const SAMPLE_STATUSES = [
  { value: 'not_placed', label: sampleStatus('available', null, null).label },
  { value: 'stored', label: sampleStatus('available', null, 'A1').label },
  { value: 'released', label: sampleStatus('available', 'released').label },
  ...[
    'reserved',
    'frozen',
    'quarantined',
    'hold_exceeded',
    'expired',
    'consumed',
    'disposed',
  ].map((value) => ({ value, label: sampleStatus(value).label })),
]

export function useSampleFilterFields(): readonly SheetbaseField[] {
  const { project, owner } = useRecordFilterFields()

  return useMemo(
    () => [
      textFilter('identifier', t('library.samples.list.id')),
      textFilter('name', t('library.samples.list.name')),
      textFilter('type', t('library.samples.list.type')),
      textFilter('location', t('library.samples.list.location')),
      choiceFilter('status', t('library.samples.list.status'), SAMPLE_STATUSES),
      project,
      owner,
      dateFilter('created', t('projects.searchFilter.fields.created')),
      dateFilter('updated', t('projects.searchFilter.fields.updated')),
    ],
    [project, owner],
  )
}
