import { z } from 'zod'

import { STARTER_READS_GLOBAL } from './early-reads'
import { pagePattern } from './route-warm-start'
import starter from './starter-reads.json'
import type { ReadSpec } from './data-client'

export const USER_MARK = '__USER_ID__'

export const WORKSPACE_MARK = '__WORKSPACE_ID__'

export const IDS_GLOBAL = '__sheetbaseStarterIds'

export interface StarterIds {
  user: string
  workspace: string
}

const readSpec = z.object({
  method: z.enum(['GET', 'POST']),
  path: z.string(),
  headers: z.record(z.string(), z.string()),
  body: z.string().optional(),
})

const pages = z
  .object({ pages: z.record(z.string(), z.array(readSpec)) })
  .parse(starter).pages

export function starterReadsFor(
  pathname: string,
  ids: StarterIds | null,
): ReadSpec[] {
  if (!ids) return []
  const { pattern, subjects } = pagePattern(pathname)

  if (subjects.length > 0) return []

  const fill = (text: string) =>
    text
      .split(USER_MARK)
      .join(ids.user)
      .split(WORKSPACE_MARK)
      .join(ids.workspace)

  return (pages[pattern] ?? []).map((read) => ({
    ...read,
    path: fill(read.path),
    body: read.body === undefined ? undefined : fill(read.body),
  }))
}

export function starterScriptFor(
  pathname: string,
  ids: StarterIds | null,
): string {
  if (!ids) return ''
  const reads = starterReadsFor(pathname, ids)

  const literal = (value: string | StarterIds | ReadSpec[]) =>
    JSON.stringify(value)
      .replaceAll('<', '\\u003c')
      .replaceAll('\u2028', '\\u2028')
      .replaceAll('\u2029', '\\u2029')

  return `window[${literal(IDS_GLOBAL)}]=${literal(ids)};${
    reads.length > 0
      ? `window[${literal(STARTER_READS_GLOBAL)}]=${literal(reads)};`
      : ''
  }`
}
