import { useQueryClient } from '@tanstack/react-query'

import { RecordDescription } from '#/components/record-description'

import { PROJECTS_KEY, setProjectDescription } from './project-data'
import type { ProjectSummary } from './project-data'

export function ProjectDescription({
  project,
  canEdit,
}: {
  project: Pick<ProjectSummary, 'id' | 'description' | 'archivedAt'>
  canEdit: boolean
}) {
  const queryClient = useQueryClient()

  return (
    <RecordDescription
      value={project.description}
      editable={canEdit && !project.archivedAt}
      save={async (next) => {
        await setProjectDescription(project.id, next)
      }}
      onShown={(next) => setShown(queryClient, project.id, next)}
      onSettled={() =>
        void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY })
      }
    />
  )
}

function setShown(
  queryClient: ReturnType<typeof useQueryClient>,
  projectId: string,
  description: string,
) {
  queryClient.setQueryData<ProjectSummary[]>(
    [...PROJECTS_KEY, 'summary'],
    (rows) =>
      rows?.map((row) =>
        row.id === projectId
          ? { ...row, description: description || null }
          : row,
      ),
  )
}
