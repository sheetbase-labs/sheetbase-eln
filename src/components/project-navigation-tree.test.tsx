import { cleanup, render, screen, within } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it } from 'vitest'

import { ProjectNavigationTree } from './project-navigation-tree'
import type {
  NotebookRecord,
  Project,
  ProjectFolder,
} from '#/lib/notebook-data'

async function renderTree(ui: React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  await router.load()

  return render(<RouterProvider router={router} />)
}

afterEach(cleanup)

const project: Project = {
  id: 'project-id',
  key: 'PRJ-01',
  title: 'Stability programme',
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  archivedAt: null,
}

const folders: ProjectFolder[] = [
  {
    id: 'assays-id',
    projectId: project.id,
    parentId: null,
    identifier: 'F-01',
    name: 'Assays',
  },
  {
    id: 'results-id',
    projectId: project.id,
    parentId: 'assays-id',
    identifier: 'F-02',
    name: 'Results',
  },
]

function record(
  id: string,
  title: string,
  kind: string,
  folderId: string | null,
): NotebookRecord {
  return {
    id,
    projectId: project.id,
    folderId,
    kind,
    identifier: id,
    title,
    status: 'draft',
    tags: [],
    structureVersion: 1,
    metadataVersion: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    archivedAt: null,
    deletedAt: null,
    createdByUserId: 'user-id',
    updatedByUserId: null,
    properties: {},
    lockedAt: null,
    lockedByRevisionId: null,
  }
}

describe('ProjectNavigationTree', () => {
  it('renders the canonical project, folder, and object hierarchy', async () => {
    await renderTree(
      <ProjectNavigationTree
        project={project}
        folders={folders}
        records={[
          record('experiment-id', 'Stability run', 'experiment', 'results-id'),
          record('sample-id', 'Reference sample', 'sample', null),
          record('report-id', 'Orphaned report', 'report', 'missing-folder'),
        ]}
        activeRecordId="experiment-id"
      />,
    )

    const contents = screen.getByRole('list', {
      name: 'Stability programme contents',
    })

    expect(within(contents).getByText('Assays')).toBeTruthy()
    expect(within(contents).getByText('Results')).toBeTruthy()
    expect(
      screen.getByRole('link', { name: 'Stability run' }).getAttribute('href'),
    ).toBe('/experiments/experiment-id')
    expect(
      screen
        .getByRole('link', { name: 'Reference sample' })
        .getAttribute('href'),
    ).toBe('/samples/sample-id')
    expect(
      screen
        .getByRole('link', { name: 'Orphaned report' })
        .getAttribute('href'),
    ).toBe('/reports/report-id')
  })

  it('marks the active stable object destination as current', async () => {
    await renderTree(
      <ProjectNavigationTree
        project={project}
        folders={[]}
        records={[record('record-id', 'Active record', 'report', null)]}
        activeRecordId="record-id"
      />,
    )
    expect(
      screen
        .getByRole('link', { name: 'Active record' })
        .getAttribute('aria-current'),
    ).toBe('page')
  })
})
