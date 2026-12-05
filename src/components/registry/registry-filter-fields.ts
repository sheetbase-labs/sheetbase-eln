import { useMemo } from 'react'
import type { SheetbaseField } from '@sheetbase-labs/sheetbase-shared'

import {
  choiceFilter,
  customValueFields,
  dateFilter,
  textFilter,
} from '#/components/inventory/list-filter-fields'
import type {
  CustomFieldValues,
  RegistryEntry,
  RegistryModel,
} from '#/lib/bio-registry'
import type { z } from 'zod'
import { t } from '#/copy'

function customFieldValues(
  fields: CustomFieldValues | null,
): Record<string, z.core.util.JSONType> | null {
  if (!fields) return null

  const values: Record<string, z.core.util.JSONType> = {}

  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) values[key] = value
  }

  return values
}

export function useRegistryFilterFields(
  models: readonly RegistryModel[],
  entries: readonly RegistryEntry[],
): readonly SheetbaseField[] {
  return useMemo(
    () => [
      textFilter('identifier', t('registry.columns.number')),
      textFilter('name', t('registry.columns.name')),
      choiceFilter(
        'kind',
        t('registry.columns.kind'),
        models.map((m) => ({ value: m.key, label: m.name })),
      ),
      choiceFilter('status', t('registry.columns.status'), [
        { value: 'active', label: t('registry.statuses.active') },
        { value: 'retired', label: t('registry.statuses.retired') },
      ]),
      dateFilter('added', t('registry.columns.added')),
      ...customValueFields(
        entries.map((e) => customFieldValues(e.custom_fields)),
      ),
    ],
    [models, entries],
  )
}
