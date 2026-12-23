import { z } from 'zod'

import { isRecord } from './points'

// A plugin may bring its own lab setup: a `setup.json` at the root of the
// package, in the same `sheetbase-setup` format the Setup file page exports
// (docs/api/setup-file-api.md). Installing the plugin never applies it; an
// administrator reviews it and decides item by item.

export const PLUGIN_SETUP_FILE = 'setup.json'

const SECTIONS = [
  'termLists',
  'sheetLayouts',
  'recordTypes',
  'workflows',
  'templates',
  'pipelines',
]

const keySchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/)

export function checkPluginSetup(text: string): string[] {
  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    return [`${PLUGIN_SETUP_FILE} is not valid JSON`]
  }

  if (!isRecord(value) || value.format !== 'sheetbase-setup') {
    return [`${PLUGIN_SETUP_FILE} is not a sheetbase-setup document`]
  }

  if (value.formatVersion !== 1) {
    return [`${PLUGIN_SETUP_FILE}: formatVersion must be 1`]
  }

  if (!isRecord(value.contents)) {
    return [`${PLUGIN_SETUP_FILE}: contents must be an object`]
  }

  const errors: string[] = []
  let items = 0

  for (const [section, list] of Object.entries(value.contents)) {
    if (!SECTIONS.includes(section)) {
      errors.push(`${PLUGIN_SETUP_FILE}: unknown section ${section}`)
      continue
    }

    if (!Array.isArray(list)) {
      errors.push(`${PLUGIN_SETUP_FILE}: ${section} must be a list`)
      continue
    }

    const seen = new Set<string>()

    for (const item of list) {
      items += 1
      const key = keySchema.safeParse(isRecord(item) ? item.key : undefined)

      if (!key.success) {
        errors.push(`${PLUGIN_SETUP_FILE}: every ${section} item needs a key`)
      } else if (seen.has(key.data)) {
        errors.push(
          `${PLUGIN_SETUP_FILE}: ${section} repeats the key ${key.data}`,
        )
      } else {
        seen.add(key.data)
      }
    }
  }

  if (errors.length === 0 && items === 0) {
    errors.push(`${PLUGIN_SETUP_FILE} has nothing in it`)
  }

  return errors
}
