import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import { experimentPath } from '#/lib/navigation'

import type { FeatureActionResult } from '../define'
import type { ElnImportAction } from './cards'

const importReply = z.object({
  created: z.array(z.object({ id: z.string() })),
  warnings: z.array(z.string()).default([]),
})

export async function runElnImportAction(
  _client: DataClient,
  action: ElnImportAction,
): Promise<FeatureActionResult | undefined> {
  const response = await fetch(
    `/api/import/eln?projectId=${encodeURIComponent(action.projectId)}&fileRecordId=${encodeURIComponent(action.fileRecordId)}`,
    { method: 'POST', credentials: 'same-origin' },
  )

  if (!response.ok) {
    const failure = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(await response.json().catch(() => null))

    throw new Error(
      failure.success ? failure.data.error.message : 'The import failed.',
    )
  }

  const reply = importReply.parse(await response.json())
  const first = reply.created.at(0)

  return {
    openHref: first ? experimentPath(first.id) : undefined,
    note: `${reply.created.length} experiment(s) imported as drafts${reply.warnings.length ? `; ${reply.warnings.length} note(s) about what was left out` : ''}.`,
  }
}
