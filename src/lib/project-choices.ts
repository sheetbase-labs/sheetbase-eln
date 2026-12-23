import { useQuery } from '@tanstack/react-query'

import { DEFAULT_MODALITIES, DEFAULT_STAGES } from './project-choice-defaults'
import { notebookDataClient } from './notebook-data'
import { workspaceGeneralQueryKey } from './workspace-general'

export interface ProjectChoices {
  modalities: string[]
  stages: string[]
}

interface ChoicesWire {
  project_choices: { modalities?: string[]; stages?: string[] } | null
}

export function parseChoiceLines(text: string): string[] {
  return [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ]
}

export function resolveProjectChoices(
  stored: { modalities?: string[]; stages?: string[] } | null | undefined,
): ProjectChoices {
  const modalities = stored?.modalities ?? []
  const stages = stored?.stages ?? []

  return {
    modalities: modalities.length > 0 ? modalities : [...DEFAULT_MODALITIES],
    stages: stages.length > 0 ? stages : [...DEFAULT_STAGES],
  }
}

/** The options for a choice list, keeping a value the project already holds. */
export function withCurrent(
  choices: readonly string[],
  current: string | null | undefined,
): string[] {
  return current && !choices.includes(current)
    ? [...choices, current]
    : [...choices]
}

export function useProjectChoices(): ProjectChoices {
  const query = useQuery({
    queryKey: [...workspaceGeneralQueryKey, 'project-choices'],
    queryFn: async () => {
      const rows = await notebookDataClient.list<ChoicesWire>(
        'workspace_settings',
        '?select=project_choices&limit=1',
      )

      return resolveProjectChoices(rows[0]?.project_choices)
    },
    staleTime: 60_000,
  })

  return query.data ?? resolveProjectChoices(null)
}

export async function updateProjectChoices(
  workspaceId: string,
  choices: Partial<ProjectChoices>,
): Promise<void> {
  await notebookDataClient.rpc('update_project_choices', {
    p_workspace_id: workspaceId,
    p_modalities: choices.modalities ?? null,
    p_stages: choices.stages ?? null,
  })
}
