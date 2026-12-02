/**
 * Starter reads: what a page asks for, known before anyone has opened it.
 *
 * Early reads (early-reads.ts) send a page's usual reads from the head of the
 * page, so their answers travel while the code loads. They come from what the
 * warm start learned on an earlier visit, so a first visit (a new device, a
 * private window, a lab's first look at the demo) had nothing to send and
 * waited for the code, then for each wave of reads, one after the other.
 *
 * `starter-reads.json` is that learned list for each main page, taken from a
 * real tour of the app (`scripts/capture-starter-reads.mjs`). It names the
 * person and the lab by a mark, filled in here, and holds only reads every
 * person's page makes: a read that names another record, or a date, is left
 * out. A starter read the page does not ask for is dropped after a few seconds,
 * like any warm-start guess, and every read still runs as the signed-in person
 * through the batch route, so row-level security applies as for the page.
 */
import { z } from 'zod'

import { STARTER_READS_GLOBAL } from './early-reads'
import { pagePattern } from './route-warm-start'
import starter from './starter-reads.json'
import type { ReadSpec } from './data-client'

/** Stands for the signed-in person's id in a starter read. */
export const USER_MARK = '__USER_ID__'

/** Stands for the open lab's id in a starter read. */
export const WORKSPACE_MARK = '__WORKSPACE_ID__'

/** Where the page leaves the ids the starter reads were filled with (the capture script reads it). */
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

/** The starter reads of the page at `pathname`, filled in for this person and lab. */
export function starterReadsFor(
  pathname: string,
  ids: StarterIds | null,
): ReadSpec[] {
  if (!ids) return []
  const { pattern, subjects } = pagePattern(pathname)

  // A page about one record asks for that record's own reads, which only a
  // visit can teach; the starter covers the pages a person lands on.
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

/**
 * The inline script that leaves the starter reads for the page at `pathname`
 * where the early-reads script looks for them, with the ids they were filled
 * with. Empty when nobody is signed in. The script text goes in the page's
 * own HTML, so `<` and the line separators are escaped.
 */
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
