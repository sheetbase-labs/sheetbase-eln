import { z } from 'zod'

import { linkedRecordIds, useRecordLinkLabels } from '#/lib/record-link-labels'
import type { RecordLinkLabels } from '#/lib/record-link-labels'
import type { PreviewCell } from '#/lib/pipelines/result-preview'

const recordId = z.guid()

const NONE: RecordLinkLabels = {}

/**
 * The records a result's rows point at. A pipeline's result keeps a linked
 * record as its database id and no longer knows which columns held links, so
 * any value of that shape is looked up.
 */
export function usePreviewRecords(
  rows: ReadonlyArray<readonly PreviewCell[]>,
): RecordLinkLabels {
  const ids = linkedRecordIds(
    rows.flat().filter((value) => recordId.safeParse(value).success),
  )

  return useRecordLinkLabels(ids).data ?? NONE
}
