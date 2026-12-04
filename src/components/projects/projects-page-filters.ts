import type { ProjectsTab } from './projects-page'

export type ArchivedMode = 'include' | 'exclude'

export function archivedModeFor(tab: ProjectsTab): ArchivedMode {
  return tab === 'archived' ? 'include' : 'exclude'
}
