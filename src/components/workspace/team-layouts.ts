import { useCallback, useEffect, useState } from 'react'
import type { z } from 'zod'
import { toJson } from '#/lib/json'

import { notebookDataClient } from '#/lib/notebook-data'
import { restoreSavedLayouts } from '#/lib/workspace-state'
import type { SavedLayout } from '#/lib/workspace-state'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'

interface TeamLayoutWire {
  id: string
  name: string

  layout: Record<string, z.core.util.JSONType>
  updated_at: string
}

export function teamLayoutsFromRows(
  rows: TeamLayoutWire[],
  origin: string,
): SavedLayout[] {
  return restoreSavedLayouts(
    JSON.stringify(
      rows.map((row) => ({
        ...row.layout,
        id: row.id,
        name: row.name,
        savedAt: row.updated_at,
      })),
    ),
    origin,
  )
}

export function useTeamLayouts(enabled: boolean) {
  const [layouts, setLayouts] = useState<SavedLayout[]>([])

  const refresh = useCallback(async () => {
    try {
      const rows = await notebookDataClient.list<TeamLayoutWire>(
        'workspace_layouts',
        '?select=id,name,layout,updated_at&order=name.asc',
      )

      setLayouts(teamLayoutsFromRows(rows, location.origin))
    } catch {
      // Shared layouts are a convenience; the personal ones still work.
    }
  }, [])

  useEffect(() => {
    if (enabled) void refresh()
  }, [enabled, refresh])

  const share = useCallback(
    async (layout: SavedLayout) => {
      await notebookDataClient.rpc('save_team_layout', {
        p_name: layout.name,
        p_layout: pipelineJsonObjectSchema.parse(toJson(layout)),
      })
      await refresh()
    },
    [refresh],
  )

  const remove = useCallback(
    async (id: string) => {
      await notebookDataClient.rpc('delete_team_layout', { p_id: id })
      await refresh()
    },
    [refresh],
  )

  return { layouts, share, remove }
}
