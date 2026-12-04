import { z } from 'zod'

import type { RegistryEntry, RegistryModel } from '#/lib/bio-registry'

const readableScalar = z.union([z.string(), z.number()])

export function entryStatus(entry: RegistryEntry): 'active' | 'retired' {
  return entry.archived_at ? 'retired' : 'active'
}

function readableValues(
  entry: RegistryEntry,
  model: RegistryModel | undefined,
): string[] {
  return Object.entries(entry.custom_fields ?? {})
    .filter(([key]) => key !== model?.registry_sequence_field)
    .map(([, value]) => {
      const scalar = readableScalar.safeParse(value)

      return scalar.success ? String(scalar.data).trim() : ''
    })
    .filter(
      (value) =>
        value !== '' &&
        !value.startsWith('seq:') &&
        !/\bM {2}END\b/.test(value),
    )
}

export function entrySummary(
  entry: RegistryEntry,
  model: RegistryModel | undefined,
): string {
  return readableValues(entry, model).slice(0, 3).join(' · ')
}

export function entryText(entry: RegistryEntry): string {
  return [entry.identifier, entry.title, ...readableValues(entry, undefined)]
    .join(' ')
    .toLowerCase()
}
